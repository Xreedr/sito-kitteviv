//! Il ponte con Java: tre funzioni e nient'altro.
use crate::app::{start, Msg};
use jni::objects::{JClass, JString};
use jni::sys::jstring;
use jni::JNIEnv;
use std::sync::mpsc::{Receiver, Sender};
use std::sync::{Mutex, OnceLock};

static APP: OnceLock<(Mutex<Sender<Msg>>, Mutex<Receiver<String>>)> = OnceLock::new();

fn text(env: &mut JNIEnv, s: &JString) -> String {
    env.get_string(s).map(Into::into).unwrap_or_default()
}

/// Avvia l'app, o la ridisegna se la finestra è stata ricreata.
#[no_mangle]
pub extern "system" fn Java_com_kitteviv_tv_MainActivity_nativeStart(mut env: JNIEnv, _: JClass, dir: JString, lang: JString) {
    let (dir, lang) = (text(&mut env, &dir), text(&mut env, &lang));
    let mut fresh = false;
    let app = APP.get_or_init(|| {
        fresh = true;
        let (tx, rx) = start(dir.into(), &lang);
        (Mutex::new(tx), Mutex::new(rx))
    });
    if !fresh {
        let _ = app.0.lock().unwrap().send(Msg::Redraw);
    }
}

/// Aspetta il prossimo comando per lo schermo. Va chiamata da un thread a parte.
#[no_mangle]
pub extern "system" fn Java_com_kitteviv_tv_MainActivity_nativeNext(env: JNIEnv, _: JClass) -> jstring {
    let next = APP.get().and_then(|a| a.1.lock().unwrap().recv().ok()).unwrap_or_default();
    env.new_string(next).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
}

/// Un tasto ("key:Up") o un messaggio del player (JSON).
#[no_mangle]
pub extern "system" fn Java_com_kitteviv_tv_MainActivity_nativeEvent(mut env: JNIEnv, _: JClass, event: JString) {
    let event = text(&mut env, &event);
    if let (Some(app), Some(msg)) = (APP.get(), Msg::parse(&event)) {
        let _ = app.0.lock().unwrap().send(msg);
    }
}
