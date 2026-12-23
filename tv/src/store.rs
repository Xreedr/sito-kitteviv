//! Progressi, "Continua a guardare" e liste. Stesse regole e stesso formato di js/store.js:
//! chi guarda sulla TV ritrova tutto sul sito e viceversa. Prima si salva sulla TV, poi online.
use crate::net::now;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

const MAX_HISTORY: usize = 40;
const MAX_PROGRESS: usize = 3000;

pub fn kind(tv: bool) -> &'static str {
    if tv { "tv" } else { "movie" }
}
pub fn video_key(tv: bool, id: u64, s: i64, e: i64) -> String {
    if tv { format!("tv_{id}_s{s}_e{e}") } else { format!("movie_{id}") }
}
pub fn id_of(item: &Value) -> u64 {
    item["id"].as_u64().or_else(|| item["id"].as_str()?.parse().ok()).unwrap_or(0)
}
pub fn title_key(item: &Value) -> String {
    format!("{}_{}", item["type"].as_str().unwrap_or("movie"), id_of(item))
}
pub fn same_title(item: &Value, tv: bool, id: u64) -> bool {
    item["type"] == kind(tv) && id_of(item) == id
}
// I numeri di JavaScript possono arrivare come 5 o come 5.0.
pub fn number(v: &Value) -> i64 {
    v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)).unwrap_or(0)
}
fn stamp(item: &Value) -> i64 {
    match number(&item["rev"]) { 0 => number(&item["ts"]), rev => rev }
}

/// I titoli di coda contano come "finito": ultimo 5%, tra 45 secondi e 5 minuti.
pub fn is_finished(t: f64, d: f64) -> bool {
    d > 0.0 && d - t <= (d * 0.05).clamp(45.0, 300.0)
}
/// Da dove ripartire: 3 secondi prima, per riprendere il filo. 0 = dall'inizio.
pub fn resume_point(t: f64, d: f64) -> i64 {
    if t < 20.0 || is_finished(t, d) { 0 } else { (t - 3.0) as i64 }
}

#[derive(Default, Clone, Debug, PartialEq)]
pub struct Video {
    pub t: f64,
    pub d: f64,
    pub seen: bool,
    pub resume_at: i64,
    pub ratio: f64, // la riga c'è solo se c'è un punto da cui ripartire
}

#[derive(Default, Clone, Debug, PartialEq)]
pub struct Saved {
    pub history: Vec<Value>,
    pub progress: Map<String, Value>,
    pub removed: Map<String, Value>,
}

impl Saved {
    /// Dal documento di Firestore: ogni campo è un testo JSON.
    pub fn from_doc(doc: &Value) -> Saved {
        let part = |name: &str| doc[name].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(Value::Null);
        let map = |v: Value| if let Value::Object(m) = v { m } else { Map::new() };
        Saved {
            history: if let Value::Array(a) = part("items") { a } else { vec![] },
            progress: map(part("progress")),
            removed: map(part("removed")),
        }
    }
    pub fn to_doc(&self) -> Value {
        json!({
            "items": Value::from(self.history.clone()).to_string(),
            "progress": Value::from(self.progress.clone()).to_string(),
            "removed": Value::from(self.removed.clone()).to_string(),
        })
    }
    /// Due stati con gli stessi dati e le stesse date sono uguali, in qualunque ordine.
    pub fn same_as(&self, other: &Saved) -> bool {
        let titles = |s: &Saved| s.history.iter().map(|x| (title_key(x), stamp(x))).collect::<HashSet<_>>();
        let videos = |s: &Saved| s.progress.iter().map(|(k, p)| (k.clone(), number(&p["at"]))).collect::<HashSet<_>>();
        let gone = |s: &Saved| s.removed.iter().map(|(k, at)| (k.clone(), number(at))).collect::<HashSet<_>>();
        titles(self) == titles(other) && videos(self) == videos(other) && gone(self) == gone(other)
    }
}

/// Unisce due dispositivi: vince sempre il dato più recente.
pub fn merge(a: &Saved, b: &Saved) -> Saved {
    let mut removed = a.removed.clone();
    for (k, at) in &b.removed {
        if number(at) > removed.get(k).map(number).unwrap_or(0) {
            removed.insert(k.clone(), at.clone());
        }
    }
    let mut titles: HashMap<String, &Value> = HashMap::new();
    for item in a.history.iter().chain(&b.history) {
        let k = title_key(item);
        if stamp(item) <= removed.get(&k).map(number).unwrap_or(0) { continue; }
        if titles.get(&k).map_or(true, |x| stamp(item) > stamp(x)) { titles.insert(k, item); }
    }
    let mut history: Vec<Value> = titles.into_values().cloned().collect();
    history.sort_by_key(|x| (-number(&x["ts"]), title_key(x)));
    history.truncate(MAX_HISTORY);

    let mut progress = a.progress.clone();
    for (k, p) in &b.progress {
        if progress.get(k).map_or(true, |x| number(&p["at"]) > number(&x["at"])) { progress.insert(k.clone(), p.clone()); }
    }
    let mut videos: Vec<(String, Value)> = progress.into_iter().collect();
    videos.sort_by_key(|(k, p)| (-number(&p["at"]), k.clone()));
    videos.truncate(MAX_PROGRESS);
    Saved { history, progress: videos.into_iter().collect(), removed }
}

/// Una modifica alle liste, come in js/store.js:
///   { list, at } aggiunge la lista   { id } la elimina   { id, item, put, at } mette o toglie un titolo
pub fn apply(lists: &mut Vec<Value>, change: &Value) {
    let at = number(&change["at"]).max(0) as usize;
    if change["list"].is_object() {
        if !lists.iter().any(|l| l["id"] == change["list"]["id"]) { lists.insert(at.min(lists.len()), change["list"].clone()); }
        return;
    }
    if !change["item"].is_object() {
        lists.retain(|l| l["id"] != change["id"]);
        return;
    }
    for list in lists.iter_mut().filter(|l| l["id"] == change["id"]) {
        let Some(items) = list["items"].as_array_mut() else { continue };
        let key = title_key(&change["item"]);
        items.retain(|x| title_key(x) != key);
        if change["put"] == true { items.insert(at.min(items.len()), change["item"].clone()); }
    }
}

pub struct Store {
    dir: PathBuf,
    pub user: String,
    pub saved: Saved,
    pub lists: Vec<Value>,
    pub todo: Vec<Value>, // modifiche alle liste non ancora arrivate online
    pub searches: Vec<String>,
}

impl Store {
    pub fn open(dir: PathBuf, user: &str) -> Store {
        let mut s = Store { dir, user: user.into(), saved: Saved::default(), lists: vec![], todo: vec![], searches: vec![] };
        let read = |name: &str| read_file(&s.path(name));
        let list = |v: Value| if let Value::Array(a) = v { a } else { vec![] };
        let (saved, lists, todo, searches) = (Saved::from_doc(&read("saved")), list(read("lists")), list(read("todo")), list(read("searches")));
        s.searches = searches.iter().filter_map(|x| x.as_str().map(String::from)).collect();
        (s.saved, s.lists, s.todo) = (saved, lists, todo);
        s
    }
    fn path(&self, name: &str) -> PathBuf {
        let user: String = self.user.bytes().map(|b| format!("{b:02x}")).collect(); // un nome qualsiasi diventa un nome di file valido
        self.dir.join(format!("{user}_{name}.json"))
    }
    pub fn write_saved(&self) { write_file(&self.path("saved"), &self.saved.to_doc()); }
    pub fn write_lists(&self) {
        write_file(&self.path("todo"), &self.todo.clone().into());
        write_file(&self.path("lists"), &self.lists.clone().into());
    }

    // ── Progressi ──

    pub fn video(&self, tv: bool, id: u64, s: i64, e: i64) -> Video {
        let Some(p) = self.saved.progress.get(&video_key(tv, id, s, e)) else { return Video::default() };
        let (t, d) = (p["t"].as_f64().unwrap_or(0.0), p["d"].as_f64().unwrap_or(0.0));
        let resume_at = resume_point(t, d);
        Video { t, d, seen: p["seen"] == true, resume_at, ratio: if d > 0.0 && resume_at > 0 { (t / d).min(1.0) } else { 0.0 } }
    }
    pub fn save_video(&mut self, tv: bool, id: u64, s: i64, e: i64, t: f64, d: f64) {
        let k = video_key(tv, id, s, e);
        let seen = self.saved.progress.get(&k).map(|p| p["seen"].clone()).unwrap_or(Value::Null);
        let mut p = json!({ "t": t.round() as i64, "d": d.round() as i64, "at": now() });
        if is_finished(t, d) { p["seen"] = true.into() } else if !seen.is_null() { p["seen"] = seen }
        self.saved.progress.insert(k, p);
        self.write_saved();
    }
    pub fn set_seen(&mut self, tv: bool, id: u64, s: i64, e: i64, seen: bool) {
        let d = self.video(tv, id, s, e).d as i64;
        self.saved.progress.insert(video_key(tv, id, s, e), json!({ "t": 0, "d": d, "at": now(), "seen": seen }));
        self.write_saved();
    }

    // ── Continua a guardare ──

    pub fn in_history(&self, tv: bool, id: u64) -> Option<&Value> {
        self.saved.history.iter().find(|x| same_title(x, tv, id))
    }
    pub fn put_in_history(&mut self, mut item: Value) {
        let (tv, id, at) = (item["type"] == "tv", id_of(&item), now());
        item["id"] = id.to_string().into();
        item["rev"] = at.into();
        if item["ts"].is_null() { item["ts"] = at.into(); }
        self.saved.history.retain(|x| !same_title(x, tv, id));
        self.saved.history.insert(0, item);
        self.saved.history.sort_by_key(|x| -number(&x["ts"]));
        self.saved.history.truncate(MAX_HISTORY);
        self.write_saved();
    }
    pub fn drop_from_history(&mut self, tv: bool, id: u64) {
        self.saved.removed.insert(format!("{}_{id}", kind(tv)), now().into());
        self.saved.history.retain(|x| !same_title(x, tv, id));
        self.write_saved();
    }
    /// L'episodio a cui sei arrivato, o il primo.
    pub fn target(&self, tv: bool, id: u64) -> (i64, i64) {
        if !tv { return (0, 0); }
        let at = |name: &str| self.in_history(tv, id).map(|x| number(&x[name])).filter(|n| *n > 0).unwrap_or(1);
        (at("season"), at("episode"))
    }

    // ── Liste ──

    pub fn change_lists(&mut self, mut change: Value) {
        change["key"] = format!("{}_{}", now(), self.todo.len()).into();
        apply(&mut self.lists, &change);
        self.todo.push(change);
        self.write_lists();
    }
    pub fn create_list(&mut self, name: &str) -> String {
        let (at, id) = (now(), format!("pl_{}", now()));
        self.change_lists(json!({ "list": { "id": id, "name": name.trim(), "items": [], "createdAt": at } }));
        id
    }
    pub fn in_list(&self, list: &str, tv: bool, id: u64) -> bool {
        self.lists.iter().filter(|l| l["id"] == list).any(|l| l["items"].as_array().is_some_and(|a| a.iter().any(|x| same_title(x, tv, id))))
    }
    /// Mette o toglie un titolo. Dice se adesso c'è.
    pub fn toggle_in_list(&mut self, list: &str, mut item: Value) -> bool {
        let put = !self.in_list(list, item["type"] == "tv", id_of(&item));
        if put { item["addedAt"] = now().into(); }
        self.change_lists(json!({ "id": list, "item": item, "put": put }));
        put
    }
    /// Quello che va scritto online: le liste del cloud con sopra solo le nostre modifiche.
    pub fn lists_for_cloud(cloud: Option<&Value>, sent: &[Value]) -> Vec<Value> {
        let text = cloud.and_then(|d| d["items"].as_str()).unwrap_or("[]");
        let mut lists: Vec<Value> = serde_json::from_str(text).unwrap_or_default();
        sent.iter().for_each(|c| apply(&mut lists, c));
        lists
    }
    /// Arrivate online: restano da mandare solo le modifiche fatte nel frattempo. Dice se è cambiato qualcosa.
    pub fn lists_arrived(&mut self, mut lists: Vec<Value>, sent: &[Value]) -> bool {
        self.todo.retain(|c| !sent.iter().any(|s| s["key"] == c["key"]));
        self.todo.iter().for_each(|c| apply(&mut lists, c));
        let changed = lists != self.lists;
        self.lists = lists;
        self.write_lists();
        changed
    }

    // ── Ricerche recenti: solo su questa TV ──

    pub fn add_search(&mut self, text: &str) {
        let q = text.trim().to_string();
        if q.chars().count() < 2 { return; }
        self.searches.retain(|x| x.to_lowercase() != q.to_lowercase());
        self.searches.insert(0, q);
        self.searches.truncate(8);
        write_file(&self.path("searches"), &json!(self.searches));
    }
}

pub fn read_file(path: &PathBuf) -> Value {
    std::fs::read_to_string(path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null)
}
/// Prima un file a parte, poi lo scambio: se la TV si spegne a metà resta quello vecchio, intero.
pub fn write_file(path: &PathBuf, value: &Value) {
    let new = path.with_extension("new");
    if std::fs::write(&new, value.to_string()).is_ok() { let _ = std::fs::rename(&new, path); }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    pub fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("kitteviv-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }
    fn saved(history: Value, progress: Value, removed: Value) -> Saved {
        Saved::from_doc(&json!({ "items": history.to_string(), "progress": progress.to_string(), "removed": removed.to_string() }))
    }

    #[test]
    fn credits_count_as_finished() {
        assert!(!is_finished(1200.0, 2700.0) && is_finished(2570.0, 2700.0) && !is_finished(6800.0, 7200.0) && is_finished(6905.0, 7200.0) && !is_finished(0.0, 0.0));
    }
    #[test]
    fn progress_survives_a_restart() {
        let dir = temp("restart");
        let mut s = Store::open(dir.clone(), "ma/ury");
        s.save_video(true, 5, 2, 4, 1394.6, 2700.0);
        let v = Store::open(dir, "ma/ury").video(true, 5, 2, 4);
        assert_eq!((v.resume_at, v.seen), (1392, false));
        s.save_video(true, 5, 2, 4, 2695.0, 2700.0);
        let v = s.video(true, 5, 2, 4);
        assert_eq!((v.resume_at, v.seen, v.ratio), (0, true, 0.0));
    }
    #[test]
    fn newest_wins_between_devices() {
        let here = saved(json!([{"id":"1","type":"tv","episode":2,"ts":10,"rev":10},{"id":"2","type":"movie","ts":9}]), json!({"tv_1_s1_e7":{"t":5,"at":1}}), json!({}));
        let there = saved(json!([{"id":1,"type":"tv","episode":7,"ts":20}]), json!({"tv_1_s1_e7":{"t":600,"at":2}}), json!({}));
        for m in [merge(&here, &there), merge(&there, &here)] {
            assert_eq!(m.history.len(), 2);
            assert_eq!((number(&m.history[0]["episode"]), number(&m.progress["tv_1_s1_e7"]["t"])), (7, 600));
        }
    }
    #[test]
    fn a_removed_title_stays_removed_until_watched_again() {
        let there = saved(json!([{"id":"3","type":"movie","ts":4}]), json!({}), json!({}));
        assert!(merge(&saved(json!([]), json!({}), json!({"movie_3": 5})), &there).history.is_empty());
        assert_eq!(merge(&saved(json!([{"id":"3","type":"movie","ts":4,"rev":6}]), json!({}), json!({"movie_3": 5})), &there).history.len(), 1);
    }
    #[test]
    fn the_site_can_read_what_the_tv_writes() {
        let mut s = Store::open(temp("site"), "a");
        s.put_in_history(json!({ "id": 9, "type": "tv", "season": 1, "episode": 2 }));
        let doc = s.saved.to_doc();
        let items: Value = serde_json::from_str(doc["items"].as_str().unwrap()).unwrap();
        assert_eq!(items[0]["id"], "9"); // il sito salva gli id come testo
        assert!(Saved::from_doc(&doc).same_as(&s.saved));
        assert_eq!(s.target(true, 9), (1, 2));
    }
    #[test]
    fn lists_made_elsewhere_are_kept() {
        let mut s = Store::open(temp("lists"), "a");
        s.lists = vec![json!({"id":"x","name":"Old","items":[]})];
        assert!(s.toggle_in_list("x", json!({"id": 1, "type": "movie"})));
        let cloud = json!({ "items": r#"[{"id":"s","name":"Saturday","items":[]},{"id":"x","name":"Old","items":[]}]"# });
        let sent = s.todo.clone();
        let lists = Store::lists_for_cloud(Some(&cloud), &sent);
        s.create_list("Meanwhile"); // fatta mentre la richiesta è in viaggio
        assert!(s.lists_arrived(lists, &sent));
        assert_eq!(s.lists.iter().map(|l| l["name"].as_str().unwrap()).collect::<Vec<_>>(), ["Meanwhile", "Saturday", "Old"]);
        assert!(s.in_list("x", false, 1) && s.todo.len() == 1);
    }
}
