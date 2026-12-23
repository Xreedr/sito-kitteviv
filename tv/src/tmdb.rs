//! Titoli e immagini da themoviedb.org, come js/tmdb.js.
use crate::net::{self, encode, now, quoted_after, Fail};
use crate::text::code;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock};

const API: &str = "https://api.themoviedb.org/3";
const SITE: &str = include_str!("../../js/tmdb.js"); // la chiave sta scritta solo lì
const MAX_CACHE: usize = 300; // risposte: le TV hanno poca memoria

pub type Params<'a> = &'a [(&'a str, &'a str)];

pub fn get(path: &str, params: Params) -> Result<Arc<Value>, Fail> {
    static CACHE: OnceLock<Mutex<HashMap<String, (i64, Arc<Value>)>>> = OnceLock::new();
    let cache = CACHE.get_or_init(Default::default);
    let mut url = format!("{API}{path}?api_key={}&language={}", quoted_after(SITE, "const KEY"), code());
    params.iter().for_each(|(k, v)| url += &format!("&{k}={}", encode(v)));
    // La TV resta accesa per giorni: dopo un'ora i dati si richiedono.
    if let Some((at, found)) = cache.lock().unwrap().get(&url) {
        if now() - at < 3_600_000 { return Ok(found.clone()); }
    }
    let answer = Arc::new(net::call("GET", &url, None, None)?);
    let mut cache = cache.lock().unwrap();
    if cache.len() >= MAX_CACHE { cache.clear(); }
    cache.insert(url, (now(), answer.clone()));
    Ok(answer)
}

pub fn image(path: &str, size: &str) -> String {
    if path.is_empty() { String::new() } else { format!("https://image.tmdb.org/t/p/{size}{path}") }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Title {
    pub tv: bool,
    pub id: u64,
    pub name: String,
    pub year: String,
    pub rating: String,
    pub overview: String,
    pub backdrop: String,
    pub poster: String,
}

pub fn str_of<'a>(v: &'a Value, names: &[&str]) -> &'a str {
    names.iter().filter_map(|n| v[*n].as_str()).find(|s| !s.is_empty()).unwrap_or("")
}
pub fn list<'a>(v: &'a Value) -> &'a [Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}

pub fn title(raw: &Value, tv: Option<bool>) -> Title {
    let vote = raw["vote_average"].as_f64().unwrap_or(0.0);
    Title {
        tv: tv.unwrap_or(raw["media_type"] == "tv"),
        id: raw["id"].as_u64().unwrap_or(0),
        name: str_of(raw, &["title", "name"]).into(),
        year: str_of(raw, &["release_date", "first_air_date"]).chars().take(4).collect(),
        rating: if vote > 0.0 { format!("{vote:.1}") } else { String::new() },
        overview: str_of(raw, &["overview"]).into(),
        backdrop: str_of(raw, &["backdrop_path"]).into(),
        poster: str_of(raw, &["poster_path"]).into(),
    }
}
pub fn has_image(x: &Value) -> bool {
    !str_of(x, &["poster_path", "backdrop_path"]).is_empty()
}

pub fn titles(path: &str, tv: Option<bool>, params: Params) -> Result<Vec<Title>, Fail> {
    let data = get(path, params)?;
    Ok(list(&data["results"]).iter().filter(|x| (tv.is_some() || x["media_type"] != "person") && has_image(x)).map(|x| title(x, tv)).collect())
}

/// Prima quelli consigliati a chi ha visto questo, poi quelli dello stesso genere se sono pochi.
pub fn similar(tv: bool, id: u64) -> Result<Vec<Title>, Fail> {
    let base = format!("/{}/{id}", crate::store::kind(tv));
    let mut found = titles(&format!("{base}/recommendations"), Some(tv), &[])?;
    if found.len() < 8 { found.extend(titles(&format!("{base}/similar"), Some(tv), &[]).unwrap_or_default()); }
    let mut seen = HashSet::from([id]);
    found.retain(|x| seen.insert(x.id));
    Ok(found)
}

pub fn details(tv: bool, id: u64) -> Result<Arc<Value>, Fail> {
    let lang = &code()[..2];
    let more = format!("images,{}", if tv { "content_ratings" } else { "release_dates" });
    get(&format!("/{}/{id}", crate::store::kind(tv)), &[("append_to_response", &more), ("include_image_language", &format!("{lang},en,null"))])
}

/// Il logo del titolo: prima nella lingua scelta, poi in inglese, poi senza lingua.
pub fn logo(details: &Value) -> String {
    let rank = |l: &Value| [Some(&code()[..2]), Some("en"), None].iter().position(|x| *x == l["iso_639_1"].as_str());
    // Gli SVG sulle immagini di TMDB arrivano già come PNG quando si chiede una misura.
    let best = list(&details["images"]["logos"]).iter().filter(|l| l["file_path"].is_string() && rank(l).is_some())
        .min_by(|a, b| rank(a).cmp(&rank(b)).then(b["vote_average"].as_f64().unwrap_or(0.0).total_cmp(&a["vote_average"].as_f64().unwrap_or(0.0))));
    best.map(|l| image(str_of(l, &["file_path"]), "w500")).unwrap_or_default()
}

pub fn age_rating(details: &Value) -> String {
    let find = |country: &str| {
        let tv = list(&details["content_ratings"]["results"]).iter().filter(|r| r["iso_3166_1"] == country).map(|r| str_of(r, &["rating"]));
        let movie = list(&details["release_dates"]["results"]).iter().filter(|r| r["iso_3166_1"] == country)
            .flat_map(|r| list(&r["release_dates"])).map(|x| str_of(x, &["certification"]));
        tv.chain(movie).find(|r| !r.is_empty()).map(String::from)
    };
    find(&code()[3..]).or_else(|| find("US")).unwrap_or_default()
}

pub fn seasons(details: &Value) -> Vec<i64> {
    list(&details["seasons"]).iter().filter(|x| x["season_number"].as_i64() > Some(0) && x["episode_count"].as_i64() > Some(0))
        .filter_map(|x| x["season_number"].as_i64()).collect()
}
pub fn episodes(id: u64, season: i64) -> Result<Vec<Value>, Fail> {
    Ok(list(&get(&format!("/tv/{id}/season/{season}"), &[])?["episodes"]).to_vec())
}

/// La data di oggi, "2026-12-23", senza librerie: https://howardhinnant.github.io/date_algorithms.html
pub fn date_of(ms: i64) -> String {
    let z = ms.div_euclid(86_400_000) + 719_468;
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + z.div_euclid(146_097) * 400 + (m <= 2) as i64;
    format!("{y}-{m:02}-{:02}", doy - (153 * mp + 2) / 5 + 1)
}
pub fn today() -> String {
    date_of(now())
}
/// Senza data si presume uscito: meglio un episodio in più che uno nascosto.
pub fn is_out(episode: &Value) -> bool {
    let date = str_of(episode, &["air_date"]);
    date.is_empty() || date <= today().as_str()
}

#[derive(Clone, Debug, PartialEq)]
pub struct Next {
    pub s: i64,
    pub e: i64,
    pub name: String,
}
/// L'episodio dopo questo, anche nella stagione seguente. None se non c'è o non è ancora uscito.
pub fn next_episode(id: u64, seasons: &[i64], s: i64, e: i64) -> Result<Option<Next>, Fail> {
    let pick = |s: i64, x: &Value| is_out(x).then(|| Next { s, e: x["episode_number"].as_i64().unwrap_or(1), name: str_of(x, &["name"]).into() });
    if let Some(x) = episodes(id, s)?.iter().find(|x| x["episode_number"].as_i64() > Some(e)) { return Ok(pick(s, x)); }
    let Some(after) = seasons.iter().copied().filter(|x| *x > s).min() else { return Ok(None) };
    Ok(episodes(id, after)?.first().and_then(|x| pick(after, x)))
}

/// Generi: (film, serie). 0 = non esiste per quel tipo.
pub const GENRES: [(u64, u64); 23] = [
    (28, 10759), (12, 0), (16, 16), (35, 35), (80, 80), (99, 99), (18, 18), (10751, 10751), (14, 0), (36, 0), (27, 0), (0, 10762),
    (10402, 0), (9648, 9648), (0, 10763), (0, 10764), (10749, 0), (878, 10765), (0, 10766), (53, 0), (10770, 0), (10752, 10768), (37, 37),
];
pub fn genre_names() -> Result<Vec<String>, Fail> {
    let (movie, tv) = (get("/genre/movie/list", &[])?, get("/genre/tv/list", &[])?);
    let name = |all: &Value, id: u64| list(&all["genres"]).iter().find(|g| g["id"] == id).map(|g| {
        let mut c = str_of(g, &["name"]).chars();
        c.next().map(|x| x.to_uppercase().chain(c).collect::<String>()).unwrap_or_default()
    });
    Ok(GENRES.iter().map(|g| name(&movie, g.0).or_else(|| name(&tv, g.1)).unwrap_or_default()).collect())
}

/// Quello che si salva nelle liste e in "Continua a guardare": stessi campi del sito.
pub fn saved_item(x: &Title) -> Value {
    json!({ "id": x.id.to_string(), "type": crate::store::kind(x.tv), "title": x.name, "backdrop": image(&x.backdrop, "w780"), "poster": image(&x.poster, "w342") })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dates() {
        assert_eq!(date_of(0), "1970-01-01");
        assert_eq!(date_of(951_782_400_000), "2000-02-29");
        assert_eq!(date_of(1_798_070_400_000), "2026-12-24");
    }
    #[test]
    fn the_key_comes_from_the_site() {
        assert_eq!(quoted_after(SITE, "const KEY").len(), 32);
    }
    #[test]
    fn unaired_episodes_are_not_out() {
        assert!(is_out(&json!({})) && is_out(&json!({"air_date": "2001-01-01"})) && !is_out(&json!({"air_date": "2999-01-01"})));
    }
}
