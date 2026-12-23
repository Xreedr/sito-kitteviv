//! I testi sono quelli del sito: si leggono da js/i18n.js mentre si compila. Qui ci sono solo quelli della TV.
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::OnceLock;

pub const LANGS: [(&str, &str); 5] =
    [("it-IT", "Italiano"), ("en-US", "English"), ("fr-FR", "Français"), ("es-ES", "Español"), ("de-DE", "Deutsch")];

const OWN: [(&str, [&str; 5]); 13] = [
    ("space", ["Spazio", "Space", "Espace", "Espacio", "Leerzeichen"]),
    ("erase", ["Cancella", "Delete", "Effacer", "Borrar", "Löschen"]),
    ("capitals", ["Maiuscole", "Capitals", "Majuscules", "Mayúsculas", "Großbuchstaben"]),
    ("done", ["Fatto", "Done", "OK", "Listo", "Fertig"]),
    ("exit_player", ["Indietro per uscire", "Press Back to exit", "Retour pour quitter", "Atrás para salir", "Zurück zum Beenden"]),
    ("pointer", ["Le frecce muovono il puntatore, OK clicca", "Arrows move the pointer, OK clicks", "Les flèches déplacent le pointeur, OK clique", "Las flechas mueven el puntero, OK hace clic", "Pfeile bewegen den Zeiger, OK klickt"]),
    ("remote", ["OK mette in pausa, destra e sinistra spostano di 5 secondi, giù mostra i pulsanti", "OK pauses, left and right skip 5 seconds, down shows the buttons", "OK met en pause, gauche et droite sautent 5 secondes, bas affiche les boutons", "OK pausa, izquierda y derecha saltan 5 segundos, abajo muestra los botones", "OK pausiert, links und rechts springen 5 Sekunden, unten zeigt die Tasten"]),
    ("bar_pause", ["Pausa", "Pause", "Pause", "Pausa", "Pause"]),
    ("bar_play", ["Riprendi", "Resume", "Reprendre", "Reanudar", "Weiter"]),
    ("bar_menu", ["Audio e sottotitoli", "Audio and subtitles", "Audio et sous-titres", "Audio y subtítulos", "Audio und Untertitel"]),
    ("video_source", ["Fonte: {n}", "Source: {n}", "Source : {n}", "Fuente: {n}", "Quelle: {n}"]),
    ("sync_off", ["Non riesco a leggere i tuoi dati online. Resta tutto salvato su questa TV.", "Can’t reach your online data. Everything stays saved on this TV.", "Données en ligne inaccessibles. Tout reste enregistré sur cette TV.", "No se puede acceder a tus datos en línea. Todo queda guardado en esta TV.", "Deine Online-Daten sind nicht erreichbar. Alles bleibt auf diesem Fernseher gespeichert."]),
    ("watched", ["Visto", "Watched", "Vu", "Visto", "Gesehen"]),
];

static LANG: AtomicUsize = AtomicUsize::new(0);
pub fn lang() -> usize {
    LANG.load(Ordering::Relaxed)
}
pub fn set_lang(i: usize) {
    LANG.store(i % LANGS.len(), Ordering::Relaxed);
}
/// "it", "it-IT", "it_IT" → 0. Una lingua che non c'è diventa inglese.
pub fn find_lang(code: &str) -> usize {
    LANGS.iter().position(|l| l.0.get(..2) == code.get(..2)).unwrap_or(1)
}
pub fn code() -> &'static str {
    LANGS[lang()].0
}

/// Le stringhe tra apici di una riga di JavaScript.
fn strings(line: &str) -> Vec<String> {
    let (mut found, mut chars) = (vec![], line.chars());
    while let Some(quote) = chars.find(|c| *c == '\'' || *c == '"') {
        let mut one = String::new();
        while let Some(c) = chars.next() {
            match c {
                '\\' => one.extend(chars.next()),
                c if c == quote => break,
                c => one.push(c),
            }
        }
        found.push(one);
    }
    found
}

pub fn table() -> &'static HashMap<String, Vec<String>> {
    static TABLE: OnceLock<HashMap<String, Vec<String>>> = OnceLock::new();
    TABLE.get_or_init(|| {
        let site = include_str!("../../js/i18n.js").lines().filter_map(|line| {
            let (name, rest) = line.trim().split_once(": [")?;
            let words = strings(rest);
            (words.len() == 5).then(|| (name.to_string(), words))
        });
        let own = OWN.iter().map(|(k, v)| (k.to_string(), v.iter().map(|s| s.to_string()).collect()));
        site.chain(own).collect()
    })
}

pub fn t(name: &str) -> String {
    table().get(name).map(|x| x[lang()].clone()).unwrap_or_else(|| name.to_string())
}
/// tv("resumed_from", &[("t", "12:03")])
pub fn tv(name: &str, vars: &[(&str, &str)]) -> String {
    vars.iter().fold(t(name), |text, (k, v)| text.replace(&format!("{{{k}}}"), v))
}
pub fn tn(name: &str, n: i64) -> String {
    let key = if n == 1 { format!("{name}_1") } else { name.to_string() };
    tv(&key, &[("n", &n.to_string())])
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_text_of_the_site_is_read() {
        let lines = include_str!("../../js/i18n.js").lines().filter(|l| l.contains(": [") && !l.contains("//")).count();
        assert_eq!(table().len(), lines + OWN.len());
        assert_eq!(table()["min_left"][0], "Mancano {n} min");
    }
    #[test]
    fn unknown_languages_become_english() {
        assert_eq!((find_lang("it"), find_lang("de_AT"), find_lang("pt-BR"), find_lang("")), (0, 4, 1, 1));
    }
}
