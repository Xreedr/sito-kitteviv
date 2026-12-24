//! "Guarda sulla TV": la richiesta che il telefono lascia nel cloud. Stesse regole di js/cast.js.
use crate::cloud::{CloudError, Session};
use crate::net::now;
use crate::store::number;
use crate::tmdb::{self, Title};
use serde_json::{json, Value};

pub const LOOK_EVERY: i64 = 5000;
pub const QUICK: i64 = 1500; // mentre il telefono comanda
pub const QUICK_FOR: i64 = 600_000;

/// L'ultima richiesta vista e quando si è guardato.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Seen { pub last: i64, pub at: i64, pub order: i64 }
pub struct Start { pub title: Title, pub s: i64, pub e: i64, pub t: i64, pub source: usize }

fn read(doc: Option<&Value>) -> Value { field(doc, "cast") }
fn field(doc: Option<&Value>, name: &str) -> Value {
    doc.and_then(|d| serde_json::from_str(d[name].as_str()?).ok()).unwrap_or_default()
}
/// Se si guarda di continuo basta che la richiesta sia nuova: gli orologi possono non andare d'accordo.
/// Appena aperta l'app, invece, valgono solo quelle degli ultimi due minuti.
fn is_for_tv(cast: &Value, seen: Seen, now: i64) -> bool {
    let at = number(&cast["at"]);
    if at == 0 || cast["done"] == true { return false; }
    if now - seen.at < 60_000 { at != seen.last } else { (now - at).abs() < 120_000 }
}

/// Guarda se c'è qualcosa da far partire. Con più TV accese lo prende solo la prima che arriva.
pub fn look(session: &mut Session, seen: Seen) -> Result<(Seen, Option<Start>, Option<Value>), CloudError> {
    let (mut cast, mut order) = (Value::Null, Value::Null);
    session.update("playlists", |doc| { (cast, order) = (read(doc), field(doc, "press")); None })?;
    let (time, at) = (now(), number(&cast["at"]));
    let looked = Seen { last: at, at: time, order: number(&order["at"]) };
    // Il primo comando che si trova è di prima.
    let order = (seen.at > 0 && looked.order != seen.order).then_some(order);
    if !is_for_tv(&cast, seen, time) { return Ok((looked, None, order)); }
    let is_tv = cast["type"] == "tv";
    let Some(id) = cast["id"].as_u64() else { return Ok((looked, None, order)) };
    // Prima il titolo: se non arriva, la richiesta resta lì per il prossimo giro.
    let info = tmdb::details(is_tv, id).map_err(|_| CloudError::Offline)?;
    let mut mine = false;
    session.update("playlists", |doc| {
        let mut there = read(doc);
        mine = number(&there["at"]) == at && there["done"] != true;
        if !mine { return None; }
        there["done"] = true.into();
        let mut new = doc?.clone();
        new["cast"] = there.to_string().into();
        Some(new)
    })?;
    let (s, e) = if is_tv { (number(&cast["s"]).max(1), number(&cast["e"]).max(1)) } else { (0, 0) };
    Ok((looked, mine.then(|| Start { title: tmdb::title(&info, Some(is_tv)), s, e, t: number(&cast["t"]), source: number(&cast["source"]).clamp(0, 2) as usize }), None))
}

/// Si scrive solo quando cambia qualcosa che il telefono non può calcolare da sé, e ogni tanto per dire che la TV è accesa.
pub fn must_tell(told: Option<&Value>, state: Option<&Value>) -> bool {
    let (Some(old), Some(new)) = (told, state) else { return told.is_some() != state.is_some() };
    if ["type", "id", "s", "e", "name", "d", "paused", "ours", "next", "got"].iter().any(|k| old[k] != new[k]) { return true; }
    let passed = number(&new["at"]) - number(&old["at"]);
    if passed < 3000 { return false; }
    let expected = number(&old["t"]) + if old["paused"] == true { 0 } else { passed / 1000 };
    (number(&new["t"]) - expected).abs() > 5 || passed > 30_000
}
/// Scrive cosa si sta guardando, o che si è smesso: ma solo se l'ultimo a scrivere è questa TV.
pub fn tell(session: &mut Session, me: &str, state: Option<&Value>) -> Result<(), CloudError> {
    session.update("playlists", |doc| {
        if state.is_none() && field(doc, "tv")["by"] != me { return None; }
        let mut new = doc.cloned().unwrap_or_else(|| json!({ "at": 0 }));
        new["tv"] = state.map(Value::to_string).unwrap_or_default().into();
        Some(new)
    })
}

/// Il documento delle liste da riscrivere, senza perdere quello che si dicono telefono e TV.
pub fn lists_doc(doc: Option<&Value>, lists: &[Value]) -> Value {
    let mut new = json!({ "items": Value::from(lists.to_vec()).to_string(), "at": now() });
    for name in ["cast", "tv", "press"] { if let Some(x) = doc.and_then(|d| d[name].as_str()) { new[name] = x.into(); } }
    new
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_new_requests_are_taken() {
        let now = 1_000_000_000_000;
        let (new, old) = (json!({ "at": now - 1000 }), json!({ "at": now - 3_600_000 }));
        let watching = Seen { last: 5, at: now - 5000, order: 0 };
        assert!(!is_for_tv(&Value::Null, Seen::default(), now));
        assert!(!is_for_tv(&json!({ "at": now, "done": true }), watching, now));
        assert!(is_for_tv(&new, Seen::default(), now) && !is_for_tv(&old, Seen::default(), now)); // appena aperta
        assert!(is_for_tv(&old, watching, now)); // orologio sbagliato, ma richiesta nuova
        assert!(!is_for_tv(&new, Seen { last: now - 1000, ..watching }, now)); // già vista
        assert!(!is_for_tv(&old, Seen { last: 5, at: now - 8 * 3_600_000, order: 0 }, now)); // rimasta spenta
    }
    #[test]
    fn saving_lists_keeps_the_request() {
        let doc = json!({ "items": "[]", "at": 1, "cast": "{\"at\":7}" });
        assert_eq!(read(Some(&lists_doc(Some(&doc), &[])))["at"], 7);
        assert!(lists_doc(None, &[]).get("cast").is_none());
        assert_eq!(lists_doc(Some(&json!({ "tv": "x", "press": "y" })), &[])["press"], "y");
    }
    #[test]
    fn the_phone_hears_only_what_it_cannot_guess() {
        let state = |at: i64, t: i64, paused: bool| json!({ "at": at, "t": t, "paused": paused });
        let told = state(0, 100, false);
        assert!(must_tell(None, Some(&told)) && must_tell(Some(&told), None) && !must_tell(None, None));
        assert!(!must_tell(Some(&told), Some(&state(10_000, 110, false)))); // va avanti da solo
        assert!(must_tell(Some(&told), Some(&state(10_000, 200, false)))); // si è spostato
        assert!(must_tell(Some(&told), Some(&state(1000, 101, true)))); // pausa
        assert!(must_tell(Some(&told), Some(&state(31_000, 131, false)))); // ancora accesa
    }
}
