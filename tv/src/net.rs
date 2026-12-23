//! Richieste HTTPS con JSON.
use serde_json::Value;
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, PartialEq)]
pub enum Fail {
    Offline,
    Status(u16, String), // codice e messaggio del server
}

fn agent() -> &'static ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    AGENT.get_or_init(|| {
        let config = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(20)))
            .timeout_connect(Some(Duration::from_secs(8)))
            .http_status_as_error(false)
            .max_idle_connections_per_host(8);
        config.build().into()
    })
}

pub fn call(method: &str, url: &str, token: Option<&str>, body: Option<&Value>) -> Result<Value, Fail> {
    let mut request = ureq::http::Request::builder().method(method).uri(url);
    if let Some(token) = token {
        request = request.header("authorization", format!("Bearer {token}"));
    }
    let sent = match body {
        Some(body) => agent().run(request.header("content-type", "application/json").body(body.to_string()).map_err(|_| Fail::Offline)?),
        None => agent().run(request.body(()).map_err(|_| Fail::Offline)?),
    };
    let mut answer = sent.map_err(|_| Fail::Offline)?;
    let status = answer.status().as_u16();
    let text = answer.body_mut().with_config().limit(20 << 20).read_to_string().map_err(|_| Fail::Offline)?;
    let json: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    if (200..300).contains(&status) {
        return Ok(json);
    }
    let error = &json["error"];
    let message = error["message"].as_str().or(error.as_str()).unwrap_or_default().to_string();
    Err(Fail::Status(status, message))
}

pub fn encode(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

pub fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Il valore tra apici dopo un nome, in un file del sito: le chiavi stanno scritte solo lì.
pub fn quoted_after<'a>(source: &'a str, name: &str) -> &'a str {
    source.split_once(name).and_then(|x| x.1.split('\'').nth(1)).unwrap_or_default()
}
