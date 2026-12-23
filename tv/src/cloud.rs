//! Firebase via REST: accesso, cronologia e liste. Stessi documenti e stesse regole di js/cloud.js.
use crate::net::{call, encode, now, quoted_after, Fail};
use serde_json::{json, Map, Value};

const SITE: &str = include_str!("../../js/cloud.js"); // chiave e progetto stanno scritti solo lì
fn key() -> &'static str { quoted_after(SITE, "apiKey:") }
fn project() -> &'static str { quoted_after(SITE, "projectId:") }

/// Per le prove: KITTEVIV_TEST_CLOUD=http://10.0.2.2:8099 ./build.sh x86_64 x86_64-linux-android usa un finto Firebase, mai quello vero.
fn host(name: &str) -> String {
    match option_env!("KITTEVIV_TEST_CLOUD") {
        Some(test) => format!("{test}/{name}"),
        None => format!("https://{name}.googleapis.com"),
    }
}

pub fn email_of(name: &str) -> String {
    format!("{name}@{}", quoted_after(SITE, "authDomain:"))
}
/// Firebase vuole almeno 6 caratteri: le password più corte si allungano come fa il sito.
/// Si contano come in JavaScript, in unità UTF-16.
fn full_password(password: &str) -> String {
    if password.encode_utf16().count() < 6 { format!("{password}-kitteviv") } else { password.into() }
}

#[derive(Clone, Default, Debug)]
pub struct Session {
    pub user: String,
    pub refresh: String, // si salva sulla TV al posto della password
    token: String,
    until: i64,
}

#[derive(Debug, PartialEq)]
pub enum LoginError { Wrong, TooMany, Offline }

pub fn login(name: &str, password: &str) -> Result<Session, LoginError> {
    let url = format!("{}/v1/accounts:signInWithPassword?key={}", host("identitytoolkit"), key());
    let body = json!({ "email": email_of(name), "password": full_password(password), "returnSecureToken": true });
    let answer = call("POST", &url, None, Some(&body)).map_err(login_error)?;
    let text = |k: &str| answer[k].as_str().unwrap_or_default().to_string();
    Ok(Session { user: name.into(), refresh: text("refreshToken"), token: text("idToken"), until: now() + 50 * 60_000 })
}

fn login_error(fail: Fail) -> LoginError {
    let Fail::Status(_, message) = fail else { return LoginError::Offline };
    let wrong = ["INVALID_LOGIN_CREDENTIALS", "INVALID_PASSWORD", "EMAIL_NOT_FOUND", "INVALID_EMAIL", "USER_DISABLED"];
    if wrong.iter().any(|w| message.starts_with(w)) { LoginError::Wrong }
    else if message.starts_with("TOO_MANY_ATTEMPTS") { LoginError::TooMany }
    else { LoginError::Offline }
}

#[derive(Debug, PartialEq)]
pub enum CloudError {
    Expired, // si rifà il login
    Offline, // si riprova dopo, i dati restano sulla TV
}

impl Session {
    pub fn saved(user: &str, refresh: &str) -> Session {
        Session { user: user.into(), refresh: refresh.into(), ..Default::default() }
    }

    fn token(&mut self) -> Result<String, CloudError> {
        if self.until > now() { return Ok(self.token.clone()); }
        let url = format!("{}/v1/token?key={}", host("securetoken"), key());
        let body = json!({ "grant_type": "refresh_token", "refresh_token": self.refresh });
        let answer = call("POST", &url, None, Some(&body)).map_err(|f| match f {
            Fail::Status(400..=403, m) if ["TOKEN_EXPIRED", "USER_DISABLED", "USER_NOT_FOUND", "INVALID_REFRESH_TOKEN"].iter().any(|x| m.starts_with(x)) => CloudError::Expired,
            _ => CloudError::Offline,
        })?;
        self.token = answer["id_token"].as_str().unwrap_or_default().into();
        if let Some(r) = answer["refresh_token"].as_str() { self.refresh = r.into(); }
        self.until = now() + 50 * 60_000;
        Ok(self.token.clone())
    }

    /// Legge il documento, lo cambia e lo riscrive. Se intanto un altro dispositivo ha salvato, si riparte dai suoi dati.
    /// change restituisce None quando non c'è niente da scrivere.
    pub fn update(&mut self, collection: &str, mut change: impl FnMut(Option<&Value>) -> Option<Value>) -> Result<(), CloudError> {
        let url = format!("{}/v1/projects/{}/databases/(default)/documents/{collection}/{}", host("firestore"), project(), encode(&self.user));
        for _ in 0..4 {
            let token = self.token()?;
            let (doc, version) = match call("GET", &url, Some(&token), None) {
                Ok(d) => (Some(from_fields(&d["fields"])), format!("currentDocument.updateTime={}", encode(d["updateTime"].as_str().unwrap_or_default()))),
                Err(Fail::Status(404, _)) => (None, "currentDocument.exists=false".into()),
                Err(Fail::Status(401, _)) => { self.until = 0; continue }
                Err(_) => return Err(CloudError::Offline),
            };
            let Some(new) = change(doc.as_ref()) else { return Ok(()) };
            match call("PATCH", &format!("{url}?{version}"), Some(&token), Some(&json!({ "fields": to_fields(&new) }))) {
                Ok(_) => return Ok(()),
                // Cambiato da un altro dispositivo tra la lettura e la scrittura: si rilegge.
                Err(Fail::Status(400 | 404 | 409 | 412, _)) => continue,
                Err(_) => return Err(CloudError::Offline),
            }
        }
        Err(CloudError::Offline)
    }
}

fn from_fields(fields: &Value) -> Value {
    let one = |v: &Value| v["stringValue"].as_str().map(Value::from)
        .or_else(|| v["integerValue"].as_str()?.parse::<i64>().ok().map(Value::from))
        .or_else(|| v["doubleValue"].as_f64().map(Value::from)).unwrap_or(Value::Null);
    Value::Object(fields.as_object().into_iter().flatten().map(|(k, v)| (k.clone(), one(v))).collect())
}
fn to_fields(doc: &Value) -> Value {
    let one = |v: &Value| match v {
        Value::Number(n) => json!({ "integerValue": n.to_string() }),
        v => json!({ "stringValue": v.as_str().unwrap_or_default() }),
    };
    Value::Object(doc.as_object().into_iter().flatten().map(|(k, v)| (k.clone(), one(v))).collect::<Map<_, _>>())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn settings_come_from_the_site() {
        assert_eq!(email_of("ale"), "ale@mystreamkitteviv.firebaseapp.com");
        assert!(key().starts_with("AIza") && project() == "mystreamkitteviv");
    }
    #[test]
    fn short_passwords_are_extended_like_on_the_site() {
        assert_eq!((full_password("abc"), full_password("abcdef")), ("abc-kitteviv".into(), "abcdef".into()));
    }
    #[test]
    fn documents_survive_the_trip() {
        let doc = json!({ "items": "[1]", "at": 1700000000000i64 });
        assert_eq!(from_fields(&to_fields(&doc)), doc);
        assert_eq!(from_fields(&Value::Null), json!({}));
    }
    #[test]
    fn errors_are_told_apart() {
        let e = |m: &str| login_error(Fail::Status(400, m.into()));
        assert_eq!((e("INVALID_LOGIN_CREDENTIALS"), e("TOO_MANY_ATTEMPTS_TRY_LATER : x"), login_error(Fail::Offline)), (LoginError::Wrong, LoginError::TooMany, LoginError::Offline));
    }
}
