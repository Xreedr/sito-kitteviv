//! "Guarda sulla TV": la richiesta che il telefono lascia nel cloud. Stesse regole di js/cast.js.
use crate::cloud::{CloudError, Session};
use crate::net::now;
use crate::store::number;
use crate::tmdb::{self, Title};
use serde_json::{json, Value};

pub const LOOK_EVERY: i64 = 5000;

/// L'ultima richiesta vista e quando si è guardato.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Seen { pub last: i64, pub at: i64 }
pub struct Start { pub title: Title, pub s: i64, pub e: i64, pub t: i64 }

fn read(doc: Option<&Value>) -> Value {
    doc.and_then(|d| serde_json::from_str(d["cast"].as_str()?).ok()).unwrap_or_default()
}
/// Se si guarda di continuo basta che la richiesta sia nuova: gli orologi possono non andare d'accordo.
/// Appena aperta l'app, invece, valgono solo quelle degli ultimi due minuti.
fn is_for_tv(cast: &Value, seen: Seen, now: i64) -> bool {
    let at = number(&cast["at"]);
    if at == 0 || cast["done"] == true { return false; }
    if now - seen.at < 60_000 { at != seen.last } else { (now - at).abs() < 120_000 }
}

/// Guarda se c'è qualcosa da far partire. Con più TV accese lo prende solo la prima che arriva.
pub fn look(session: &mut Session, seen: Seen) -> Result<(Seen, Option<Start>), CloudError> {
    let mut cast = Value::Null;
    session.update("playlists", |doc| { cast = read(doc); None })?;
    let (time, at) = (now(), number(&cast["at"]));
    let looked = Seen { last: at, at: time };
    if !is_for_tv(&cast, seen, time) { return Ok((looked, None)); }
    let is_tv = cast["type"] == "tv";
    let Some(id) = cast["id"].as_u64() else { return Ok((looked, None)) };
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
    Ok((looked, mine.then(|| Start { title: tmdb::title(&info, Some(is_tv)), s, e, t: number(&cast["t"]) })))
}

/// Il documento delle liste da riscrivere, senza perdere la richiesta che ci sta dentro.
pub fn lists_doc(doc: Option<&Value>, lists: &[Value]) -> Value {
    let mut new = json!({ "items": Value::from(lists.to_vec()).to_string(), "at": now() });
    if let Some(cast) = doc.and_then(|d| d["cast"].as_str()) { new["cast"] = cast.into(); }
    new
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_new_requests_are_taken() {
        let now = 1_000_000_000_000;
        let (new, old) = (json!({ "at": now - 1000 }), json!({ "at": now - 3_600_000 }));
        let watching = Seen { last: 5, at: now - 5000 };
        assert!(!is_for_tv(&Value::Null, Seen::default(), now));
        assert!(!is_for_tv(&json!({ "at": now, "done": true }), watching, now));
        assert!(is_for_tv(&new, Seen::default(), now) && !is_for_tv(&old, Seen::default(), now)); // appena aperta
        assert!(is_for_tv(&old, watching, now)); // orologio sbagliato, ma richiesta nuova
        assert!(!is_for_tv(&new, Seen { last: now - 1000, ..watching }, now)); // già vista
        assert!(!is_for_tv(&old, Seen { last: 5, at: now - 8 * 3_600_000 }, now)); // rimasta spenta
    }
    #[test]
    fn saving_lists_keeps_the_request() {
        let doc = json!({ "items": "[]", "at": 1, "cast": "{\"at\":7}" });
        assert_eq!(read(Some(&lists_doc(Some(&doc), &[])))["at"], 7);
        assert!(lists_doc(None, &[]).get("cast").is_none());
    }
}
