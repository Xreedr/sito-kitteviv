//! Ricerca, come js/search.js: ordine per notorietà, errori di battitura, anno ("dune 2021"), persone.
use crate::net::Fail;
use crate::tmdb::{get, has_image, list, str_of, title, Title};
use serde_json::Value;
use std::collections::HashSet;
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};
use unicode_normalization::UnicodeNormalization;

const PAGES: u64 = 3;
const PATIENCE: Duration = Duration::from_millis(1200); // le TV sono più lente dei telefoni

/// "Amélie: 2" → "amelie 2"
pub fn plain(text: &str) -> String {
    let clean: String = text.nfd().filter(|c| !('\u{300}'..='\u{36f}').contains(c) && *c != '\'' && *c != '’')
        .flat_map(char::to_lowercase).map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    clean.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn names(x: &Value) -> Vec<String> {
    ["title", "name", "original_title", "original_name"].iter().filter_map(|n| x[*n].as_str()).map(plain).collect()
}
fn name_match(x: &Value, q: &str) -> f64 {
    let names = names(x);
    if names.iter().any(|n| n == q) { 1.0 } else if names.iter().any(|n| n.starts_with(q)) { 0.5 } else { 0.0 }
}
fn has_words(x: &Value, q: &str) -> bool {
    names(x).iter().any(|n| format!(" {n}").contains(&format!(" {q}")))
}
/// Conta soprattutto quanto un titolo è seguito adesso: con "master" MasterChef viene prima del film "Master".
fn score(x: &Value, q: &str) -> f64 {
    let log = |n: &str| (1.0 + x[n].as_f64().unwrap_or(0.0)).log10();
    name_match(x, q) + 2.0 * log("popularity") + log("vote_count")
}

#[derive(Default)]
pub struct Found {
    pub items: Vec<Title>,
    pub known: bool, // almeno un titolo noto contiene le parole cercate
    pub votes: u64,  // quanto è noto il titolo più conosciuto
}

fn page(query: &str, n: u64) -> Result<Arc<Value>, Fail> {
    get("/search/multi", &[("query", query), ("page", &n.to_string())])
}

pub fn titles(query: &str) -> Result<Found, Fail> {
    let q = plain(query);
    let first = page(query, 1)?;
    let total = first["total_pages"].as_u64().unwrap_or(0);
    let mut raw: Vec<Value> = list(&first["results"]).to_vec();
    if !raw.is_empty() {
        let more = std::thread::spawn({ let q = q.clone(); move || longer_words(&q) });
        for n in 2..=PAGES.min(total) {
            if let Ok(p) = page(query, n) { raw.extend(list(&p["results"]).iter().cloned()); }
        }
        raw.extend(more.join().unwrap_or_default());
    }
    Ok(rank(raw, &q))
}

fn rank(mut raw: Vec<Value>, q: &str) -> Found {
    let mut seen = HashSet::new();
    raw.retain(|x| x["media_type"] != "person" && has_image(x) && seen.insert((x["media_type"] == "tv", x["id"].as_u64())));
    raw.sort_by(|a, b| score(b, q).total_cmp(&score(a, q)));
    Found { votes: raw.iter().filter_map(|x| x["vote_count"].as_u64()).max().unwrap_or(0), known: raw.iter().any(|x| x["vote_count"].as_u64() >= Some(300) && has_words(x, q)), items: raw.iter().map(|x| title(x, None)).collect() }
}

/// Se la parola esiste, TMDB non cerca quelle più lunghe: "master" non trova MasterChef, "masterc" sì.
/// Si prova ogni lettera in più; le risposte che tardano si saltano.
fn longer_words(q: &str) -> Vec<Value> {
    let word = q.split(' ').last().unwrap_or("");
    if word.len() < 4 || !word.bytes().all(|b| b.is_ascii_lowercase()) { return vec![]; }
    let (tx, rx) = mpsc::channel();
    let letters = Arc::new(Mutex::new((b'a'..=b'z').collect::<Vec<_>>()));
    for _ in 0..8 {
        let (tx, letters, q) = (tx.clone(), letters.clone(), q.to_string());
        std::thread::spawn(move || loop {
            let Some(letter) = letters.lock().unwrap().pop() else { return };
            let found = page(&format!("{q}{}", letter as char), 1).map(|d| list(&d["results"]).to_vec()).unwrap_or_default();
            if tx.send(found).is_err() { return; }
        });
    }
    drop(tx);
    let end = Instant::now() + PATIENCE;
    let mut all = vec![];
    while let Ok(found) = rx.recv_timeout(end.saturating_duration_since(Instant::now())) { all.extend(found); }
    all.retain(|x| has_words(x, q));
    all
}

/// "dune 2021": TMDB non trova niente se l'anno sta insieme al titolo.
pub fn split_year(query: &str) -> Option<(&str, &str)> {
    let (name, year) = query.trim().rsplit_once(' ')?;
    let year = year.trim_matches(|c| c == '(' || c == ')');
    let ok = year.len() == 4 && year.bytes().all(|b| b.is_ascii_digit()) && (year.starts_with("19") || year.starts_with("20"));
    (ok && !name.trim().is_empty()).then(|| (name.trim(), year))
}

/// Quante lettere cambiare per passare da a a b, anche due vicine scambiate.
pub fn distance(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let (mut before, mut last) = (vec![], (0..=b.len()).collect::<Vec<_>>());
    for i in 1..=a.len() {
        let mut line = vec![i];
        for j in 1..=b.len() {
            let mut d = (last[j] + 1).min(line[j - 1] + 1).min(last[j - 1] + (a[i - 1] != b[j - 1]) as usize);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] { d = d.min(before[j - 2] + 1); }
            line.push(d);
        }
        before = std::mem::replace(&mut last, line);
    }
    last[b.len()]
}

/// Il titolo noto più vicino a quello scritto: "braking bad" → "Breaking Bad".
pub fn closest(query: &str, famous: &[String]) -> Option<String> {
    let q = plain(query);
    let max = (q.chars().count() / 4).min(3);
    let words = q.split(' ').count();
    let mut best: Option<(usize, String)> = None;
    for name in famous {
        let parts: Vec<&str> = name.split_whitespace().filter(|p| !plain(p).is_empty()).collect();
        // Conta l'inizio del titolo lungo quanto la ricerca: chi scrive "avengrs" non ha finito "Avengers: Endgame".
        for n in [words, words + 1, parts.len()] {
            if n == 0 || n > parts.len() { continue; }
            let text = parts[..n].join(" ").trim_end_matches([' ', ':', ',', '-', '–']).to_string();
            let d = distance(&q, &plain(&text));
            if d > 0 && d <= max && best.as_ref().map_or(true, |b| d < b.0) { best = Some((d, text)); }
        }
    }
    best.map(|b| b.1)
}

/// I 400 titoli più votati: servono solo quando una ricerca non trova niente di noto.
fn famous() -> Vec<String> {
    let mut all: Vec<Value> = std::thread::scope(|scope| {
        let jobs: Vec<_> = ["movie", "tv"].map(|kind| scope.spawn(move || (1..=10).filter_map(|n: u32| {
            get(&format!("/discover/{kind}"), &[("sort_by", "vote_count.desc"), ("page", &n.to_string())]).ok()
        }).flat_map(|d| list(&d["results"]).to_vec()).collect::<Vec<_>>())).into_iter().collect();
        jobs.into_iter().flat_map(|j| j.join().unwrap_or_default()).collect()
    });
    all.sort_by_key(|x| std::cmp::Reverse(x["vote_count"].as_u64()));
    all.iter().flat_map(|x| [str_of(x, &["title", "name"]).to_string(), str_of(x, &["original_title", "original_name"]).to_string()]).collect()
}

/// L'attore o il regista cercato, con i suoi titoli più noti.
fn person(query: &str) -> Option<(String, Vec<Title>)> {
    let q = plain(query);
    let joined = q.replace(' ', "");
    if joined.chars().count() < 4 { return None; }
    let mut people = list(&get("/search/person", &[("query", query)]).ok()?["results"]).to_vec();
    if q.contains(' ') { // "di caprio" e "dicaprio" sono la stessa persona
        if let Ok(d) = get("/search/person", &[("query", &joined)]) { people.extend(list(&d["results"]).iter().cloned()); }
    }
    let who = people.into_iter().filter(|p| {
        let name = plain(str_of(p, &["name"]));
        let name: Vec<&str> = name.split(' ').collect();
        q.split(' ').all(|w| name.contains(&w)) || name.contains(&joined.as_str())
    }).max_by(|a, b| a["popularity"].as_f64().unwrap_or(0.0).total_cmp(&b["popularity"].as_f64().unwrap_or(0.0)))?;
    let credits = get(&format!("/person/{}/combined_credits", who["id"]), &[]).ok()?;
    // Le ospitate nei talk show e nei telegiornali non sono i suoi titoli.
    let guest = |x: &Value| {
        let role = plain(str_of(x, &["character"]));
        role.split(' ').any(|w| ["self", "himself", "herself"].contains(&w)) || role.contains("se stess")
            || list(&x["genre_ids"]).iter().any(|g| *g == 10767 || *g == 10763)
    };
    let cast = list(&credits["cast"]).iter().filter(|x| !guest(x));
    let crew = list(&credits["crew"]).iter().filter(|x| x["job"] == "Director" || x["job"] == "Creator");
    let mut seen = HashSet::new();
    let mut found: Vec<&Value> = cast.chain(crew).filter(|x| x["poster_path"].is_string() && x["vote_count"].as_u64() >= Some(100)
        && seen.insert((x["media_type"] == "tv", x["id"].as_u64()))).collect();
    found.sort_by_key(|x| std::cmp::Reverse(x["vote_count"].as_u64()));
    (found.len() >= 3).then(|| (str_of(&who, &["name"]).into(), found.iter().take(30).map(|x| title(x, None)).collect()))
}

#[derive(Default)]
pub struct Answer {
    pub items: Vec<Title>,
    pub person: Option<(String, Vec<Title>)>,
    pub person_first: bool,     // "nolan" cerca il regista, "matrix" il film
    pub better: Option<String>, // la ricerca corretta, usata perché quella scritta non trovava niente
    pub maybe: Option<String>,  // "Forse cercavi"
}

pub fn search(query: &str) -> Result<Answer, Fail> {
    if let Some((name, year)) = split_year(query) {
        let mut found = titles(name)?;
        found.items.retain(|x| x.year == year);
        if !found.items.is_empty() { return Ok(Answer { items: found.items, ..Default::default() }); }
    }
    let who = std::thread::spawn({ let q = query.to_string(); move || person(&q) });
    let found = titles(query)?;
    let person = who.join().unwrap_or(None);
    let mut maybe = None;
    if person.is_none() && found.votes < 100 {
        if let Some(better) = closest(query, &famous()) {
            if !found.items.is_empty() { maybe = Some(better) }
            else {
                let fixed = titles(&better)?;
                if !fixed.items.is_empty() { return Ok(Answer { items: fixed.items, better: Some(better), ..Default::default() }); }
            }
        }
    }
    Ok(Answer { items: found.items, person, person_first: !found.known, better: None, maybe })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn words_without_accents() {
        assert_eq!(plain("  Amélie: l'altra-2 "), "amelie laltra 2");
        assert_eq!(plain("Città di Dio"), "citta di dio");
    }
    #[test]
    fn typos_find_the_famous_title() {
        let famous = ["Breaking Bad", "Avengers: Endgame", "Interstellar"].map(String::from);
        assert_eq!(closest("braking bad", &famous).as_deref(), Some("Breaking Bad"));
        assert_eq!(closest("avengrs", &famous).as_deref(), Some("Avengers"));
        assert_eq!(closest("zzzzzzzz", &famous), None);
        assert_eq!((distance("ab", "ba"), distance("", "abc")), (1, 3));
    }
    #[test]
    fn year_after_the_name() {
        assert_eq!(split_year("dune 2021"), Some(("dune", "2021")));
        assert_eq!(split_year("dune (2021)"), Some(("dune", "2021")));
        assert_eq!((split_year("2012"), split_year("blade runner 2049x"), split_year("apollo 13")), (None, None, None));
    }
    #[test]
    fn popular_titles_come_first() {
        let raw = vec![
            json!({"id":1,"media_type":"movie","title":"Master","popularity":3.0,"vote_count":40,"poster_path":"/a"}),
            json!({"id":2,"media_type":"tv","name":"MasterChef","popularity":90.0,"vote_count":400,"poster_path":"/b"}),
            json!({"id":3,"media_type":"person","name":"Master P","popularity":99.0}),
        ];
        let found = rank(raw, "master");
        assert_eq!(found.items.iter().map(|x| x.id).collect::<Vec<_>>(), [2, 1]);
        assert!(found.known);
    }
}
