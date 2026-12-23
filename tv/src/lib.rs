//! Kitteviv per Android TV. Tutto quello che decide l'app è qui, in Rust: schermate, telecomando,
//! progressi, liste, ricerca. Android mostra solo l'HTML che arriva da qui (vedi android/).
pub mod app;
pub mod cast;
pub mod cloud;
pub mod net;
pub mod search;
pub mod store;
pub mod text;
pub mod tmdb;
pub mod view;

#[cfg(target_os = "android")]
mod android;
