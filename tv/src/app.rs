//! Lo stato dell'app: schermate, telecomando, riproduzione, sincronizzazione.
//! Gira tutto su un solo thread; le richieste di rete stanno su altri e tornano qui come messaggi.
use crate::cast;
use crate::cloud::{self, CloudError, LoginError, Session};
use crate::net::{now, quoted_after, Fail};
use crate::search::{self, Answer};
use crate::store::{is_finished, kind, merge, number, read_file, write_file, Saved, Store};
use crate::text::{self, t, tv};
use crate::tmdb::{self, saved_item, titles, Next, Title, GENRES};
use crate::view::{draw, esc, Page};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Key { Up, Down, Left, Right, Ok, Back, Erase, Next, Play, Forward, Rewind }

type Job = Box<dyn FnOnce(&mut App) + Send>;
pub enum Msg { Key(Key), Char(char), Player(Value), Pause, Resume, Redraw, Done(Job) }

impl Msg {
    pub fn parse(event: &str) -> Option<Msg> {
        let (name, value) = event.split_once(':').unwrap_or((event, ""));
        Some(match (name, value) {
            ("key", "Up") => Msg::Key(Key::Up),
            ("key", "Down") => Msg::Key(Key::Down),
            ("key", "Left") => Msg::Key(Key::Left),
            ("key", "Right") => Msg::Key(Key::Right),
            ("key", "Ok") => Msg::Key(Key::Ok),
            ("key", "Back") => Msg::Key(Key::Back),
            ("key", "Erase") => Msg::Key(Key::Erase),
            ("key", "Next") => Msg::Key(Key::Next),
            ("key", "Play") => Msg::Key(Key::Play),
            ("key", "Forward") => Msg::Key(Key::Forward),
            ("key", "Rewind") => Msg::Key(Key::Rewind),
            ("char", c) => Msg::Char(c.chars().next()?),
            ("player", json) => Msg::Player(serde_json::from_str(json).ok()?),
            ("pause", _) => Msg::Pause,
            ("resume", _) => Msg::Resume,
            _ => return None,
        })
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Action {
    None, Back, Retry, Tab(Tab), Open(Title), Genre(usize), Lang(usize), Logout,
    Letter(char), Caps, Erase, Done, Recent(String),
    Play { s: i64, e: i64, restart: bool }, PlayNext, Stay, Press(&'static [&'static str]), Menu, Source, Season(i64), Seen(i64, i64, bool), DropContinue,
    PickList, ToggleList(String), NewList, AskDelete(String), DeleteNow(String),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Tab { Home, Movies, Shows, Genres, Lists, Search, Account }

pub enum Load<T> { Loading, Ready(T), Failed }
impl<T> From<Result<T, Fail>> for Load<T> {
    fn from(r: Result<T, Fail>) -> Self { r.map_or(Load::Failed, Load::Ready) }
}

pub struct Shelf { pub name: String, pub items: Vec<Title>, pub ranked: bool }

pub struct Browse {
    pub tab: Tab,
    pub shelves: Load<Vec<Shelf>>,
    pub genres: Load<Vec<String>>,
    pub query: String,
    pub caps: bool,
    pub found: Option<(String, Load<Answer>)>,
}
#[derive(Default)]
pub struct Login { pub name: String, pub password: String, pub field: usize, pub caps: bool, pub busy: bool, pub error: String }
pub struct Detail { pub title: Title, pub info: Load<Arc<Value>>, pub season: i64, pub episodes: Vec<Value>, pub similar: Vec<Title> }

pub enum Kind {
    Login(Login),
    Browse(Browse),
    Genre { index: usize, name: String, shelves: Load<Vec<Shelf>> },
    Detail(Box<Detail>),
    Pick(Value),
    NewList { item: Option<Value>, name: String, caps: bool },
    Confirm { list: String, name: String },
}
pub struct Screen { pub id: u64, pub kind: Kind, pub row: usize, pub cols: Vec<usize> }

/// La riproduzione in corso. Le regole sono quelle di js/watch.js.
/// La barra durante il video. La disegna l'app sopra quella del player, che col telecomando non si governa bene.
/// Time: destra e sinistra spostano il video. Buttons: scelgono un pulsante. Menu e List: vanno al
/// menu del player, sulle sue schede o già fra le voci.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Bar { Off, Time, Buttons, Menu, List }

pub struct Play {
    pub id: u64,
    pub title: Title,
    pub name: String,
    pub s: i64,
    pub e: i64,
    pub t: f64,
    pub d: f64,
    pub start_at: i64,
    pub armed: bool, // finché il player non arriva al punto salvato, i suoi tempi non si salvano
    pub first_event: i64,
    pub saved_at: i64,
    pub finished: bool,
    pub next: Option<Option<Next>>, // None: non si sa ancora. Some(None): non c'è o non è uscito.
    pub episode: String,
    pub runtime: f64,
    pub countdown: Option<i64>,
    pub hint_until: i64,
    pub focus: usize,
    pub bar: Bar,
    pub bar_until: i64,
    pub paused: bool,
}

pub struct App {
    tx: Sender<Msg>,
    out: Sender<String>,
    dir: PathBuf,
    session: Arc<Mutex<Session>>,
    pub store: Store,
    screens: Vec<Screen>,
    pub play: Option<Play>,
    pub source: usize,
    page: Page,
    count: u64,
    sync_at: Option<i64>,
    syncing: bool,
    warned: bool,
    asleep: bool, // l'app non è sullo schermo
    look_at: i64, // quando guardare se il telefono ha mandato qualcosa
    looking: bool,
    cast_seen: cast::Seen,
    me: String, // che TV è, per i comandi del telefono
    got: i64,   // ultimo comando eseguito
    told: Option<Value>, // ultimo stato scritto per il telefono
    telling: bool,
    quick_until: i64, // il telefono sta comandando: si guarda più spesso
}

/// Ogni freccia sposta il player di 5 secondi.
pub const BACK: &[&str] = &["left", "left"];
pub const ON: &[&str] = &["right", "right"];
const PLAYER: &str = include_str!("../../js/watch.js");
pub const VIDSRC: &str = "https://vidsrc.to/embed/";
pub const SMASHY: &str = "https://embed.smashystream.com/playere.php?tmdb=";
/// La pagina a cui porta SMASHY: dice il minuto e capisce i tasti (spazio, frecce da 10 secondi).
const THIRD: &str = "https://anyembed.xyz";

/// Solo la prima fonte accetta un punto di partenza e comunica a che minuto sei.
pub fn source_url(source: usize, tv: bool, id: u64, s: i64, e: i64, start_at: i64) -> String {
    let path = if tv { format!("tv/{id}/{s}/{e}") } else { format!("movie/{id}") };
    match source {
        0 => {
            let start = if start_at > 0 { format!("&startAt={start_at}") } else { String::new() };
            format!("{}/{path}?lang=it&autoplay=true&primaryColor=8e7cff&secondaryColor=191b2e{start}", quoted_after(PLAYER, "const PLAYER"))
        }
        1 => format!("{VIDSRC}{path}"),
        _ => format!("{SMASHY}{id}{}", if tv { format!("&season={s}&episode={e}") } else { String::new() }),
    }
}

/// La pagina del player: il riquadro della fonte e una coda con i minuti che comunica.
fn player_page(id: u64, url: &str, vix: bool) -> String {
    format!(r#"<!DOCTYPE html><meta name=viewport content="width=device-width"><style>html,body,iframe{{margin:0;border:0;width:100%;height:100%;display:block;overflow:hidden;background:#000}}</style>
<iframe src="{}" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>
<script>var q=[];addEventListener('message',function(e){{if(e.origin!=='{}'&&e.origin!=='{THIRD}')return;var m=e.data;if(typeof m==='string'){{try{{m=JSON.parse(m)}}catch(x){{return}}}}
if(!m||m.type!=='PLAYER_EVENT')return;var d=m.data||m.event||{{}};q.push({{event:d.event,time:d.currentTime,duration:d.duration}});if(q.length>40)q.shift()}});
function take(){{var x=q;q=[];return x.length?{{id:{id},events:x}}:null}}
// Con un WebView vecchio (prima di Chrome 99) VixSrc non riempie lo schermo: il video resta di 300x150 a 10 punti dal bordo.
if({vix}&&!window.CSSLayerBlockRule){{var f=document.querySelector('iframe').style,k=Math.min(innerWidth/300,innerHeight/150);
f.position='absolute';f.width='320px';f.height='160px';f.transformOrigin='0 0';f.left=(innerWidth-300*k)/2-10*k+'px';f.top=(innerHeight-150*k)/2-10*k+'px';f.transform='scale('+k+')';f.clipPath='inset(10px)'}}</script>"#, esc(url), quoted_after(PLAYER, "const PLAYER"))
}

pub fn start(dir: PathBuf, lang: &str) -> (Sender<Msg>, Receiver<String>) {
    let ((tx, rx), (out, screen)) = (channel(), channel());
    let settings = read_file(&dir.join("settings.json"));
    text::set_lang(settings["lang"].as_u64().map(|x| x as usize).unwrap_or_else(|| text::find_lang(lang)));
    let mut app = App::new(tx.clone(), out, dir);
    std::thread::spawn(move || {
        app.begin(&settings);
        loop {
            app.render();
            let wait = if app.play.is_some() || app.sync_at.is_some() { Duration::from_millis(500) }
                else if app.can_look() { Duration::from_millis(cast::LOOK_EVERY as u64) } else { Duration::from_secs(3600) };
            match rx.recv_timeout(wait) {
                Ok(msg) => app.handle(msg),
                Err(RecvTimeoutError::Timeout) => {}
                Err(_) => return,
            }
            app.tick();
        }
    });
    (tx, screen)
}

impl App {
    pub fn new(tx: Sender<Msg>, out: Sender<String>, dir: PathBuf) -> App {
        App { tx, out, store: Store::open(dir.clone(), ""), dir, session: Default::default(), screens: vec![], play: None, source: 0, page: Page::default(), count: 0, sync_at: None, syncing: false, warned: false, asleep: false, look_at: 0, looking: false, cast_seen: Default::default(), me: format!("app{}", now()), got: 0, told: None, telling: false, quick_until: 0 }
    }
    fn begin(&mut self, settings: &Value) {
        match (settings["user"].as_str(), settings["refresh"].as_str()) {
            (Some(user), Some(refresh)) if !refresh.is_empty() => self.enter(Session::saved(user, refresh)),
            _ => { self.push(Kind::Login(Login::default())); }
        }
    }
    fn enter(&mut self, session: Session) {
        self.store = Store::open(self.dir.clone(), &session.user);
        self.session = Arc::new(Mutex::new(session));
        self.save_settings();
        self.screens.clear();
        self.push(Kind::Browse(Browse { tab: Tab::Home, shelves: Load::Loading, genres: Load::Loading, query: String::new(), caps: false, found: None }));
        self.load_tab();
        self.warned = false;
        self.syncing = false;
        (self.look_at, self.looking, self.cast_seen) = (0, false, Default::default());
        (self.told, self.telling, self.quick_until) = (None, false, 0);
        self.sync();
    }
    fn save_settings(&self) {
        // Se la sessione è occupata da una richiesta in corso, il salvataggio lo fa la sua risposta.
        let Ok(s) = self.session.try_lock() else { return };
        write_file(&self.dir.join("settings.json"), &json!({ "lang": text::lang(), "user": s.user, "refresh": s.refresh }));
    }

    // ── Lavori in sottofondo ──

    fn run<T: Send + 'static>(&self, work: impl FnOnce() -> T + Send + 'static, then: impl FnOnce(&mut App, T) + Send + 'static) {
        let tx = self.tx.clone();
        std::thread::spawn(move || {
            let result = work();
            let _ = tx.send(Msg::Done(Box::new(move |app| then(app, result))));
        });
    }
    /// La schermata che aspettava la risposta, se c'è ancora.
    fn waiting(&mut self, id: u64) -> Option<&mut Kind> {
        self.screens.iter_mut().find(|s| s.id == id).map(|s| &mut s.kind)
    }

    // ── Schermate ──

    pub fn screen(&self) -> &Screen { self.screens.last().expect("c'è sempre una schermata") }
    fn top(&mut self) -> &mut Screen { self.screens.last_mut().expect("c'è sempre una schermata") }
    fn push(&mut self, kind: Kind) -> u64 {
        self.count += 1;
        let row = matches!(kind, Kind::Browse(_)) as usize; // sotto il menu, se c'è già qualcosa
        self.screens.push(Screen { id: self.count, kind, row, cols: vec![] });
        self.count
    }
    fn send(&self, command: Value) { let _ = self.out.send(command.to_string()); }
    fn toast(&self, text: String) { self.send(json!({ "do": "toast", "text": text })); }

    fn focus(&self) -> (usize, usize) {
        // Senza un pulsante scelto si indica un posto che non c'è: la pagina non evidenzia niente.
        if let Some(p) = &self.play { return (0, if p.countdown.is_some() || p.bar == Bar::Buttons { p.focus } else { 99 }) }
        // Mentre i dati arrivano le righe cambiano: si resta sull'ultima che c'è, senza perdere il posto.
        let (s, lines) = (self.screen(), &self.page.lines);
        let row = s.row.min(lines.len().saturating_sub(1));
        let last = lines.get(row).map_or(0, |l| l.actions.len().saturating_sub(1));
        (row, s.cols.get(row).copied().unwrap_or(0).min(last))
    }
    fn set_col(&mut self, col: usize) {
        if let Some(p) = &mut self.play { p.focus = col; return }
        let row = self.focus().0;
        let s = self.top();
        s.row = row;
        if s.cols.len() <= row { s.cols.resize(row + 1, 0); }
        s.cols[row] = col;
    }

    fn render(&mut self) {
        if self.screens.is_empty() { return; }
        let page = draw(self);
        let same = page.html == self.page.html;
        self.page = page;
        let (row, col) = self.focus();
        if same {
            self.send(json!({ "do": "focus", "row": row, "col": col }));
        } else {
            let cols = if self.play.is_some() { vec![col] } else {
                let mut cols = self.screen().cols.clone();
                cols.resize(cols.len().max(row + 1), 0);
                cols[row] = col;
                cols
            };
            let playing = self.play.is_some();
            self.send(json!({ "do": "page", "html": self.page.html, "row": row, "cols": cols, "over": playing }));
        }
    }

    fn handle(&mut self, msg: Msg) {
        match msg {
            Msg::Key(k) => self.key(k),
            Msg::Char(c) => self.letter(c),
            Msg::Player(v) => self.player_events(&v),
            Msg::Pause => { self.asleep = true; self.store_play(); self.sync(); }
            Msg::Resume => { self.asleep = false; self.look_at = 0; self.sync(); }
            Msg::Redraw => {
                if self.play.is_some() { self.stop(); }
                self.page = Page::default();
            }
            Msg::Done(job) => job(self),
        }
    }
    fn tick(&mut self) {
        let now = now();
        if self.sync_at.is_some_and(|at| at <= now) { self.sync(); }
        if self.look_at <= now && !self.looking && self.can_look() { self.look_for_cast(); }
        self.tell_phone();
        if let Some(p) = &mut self.play {
            if p.hint_until > 0 && p.hint_until < now { p.hint_until = 0; }
            let idle = p.bar != Bar::Off && p.bar_until <= now;
            if p.countdown.is_some_and(|at| at <= now) { self.play_next(); }
            else if idle { self.rest(); }
        }
    }

    // ── Telecomando ──

    fn key(&mut self, key: Key) {
        if let Some(p) = &mut self.play {
            match key {
                Key::Next => { if matches!(p.next, Some(Some(_))) { self.play_next() } }
                Key::Back if p.countdown.is_some() => self.stay(),
                Key::Left if p.countdown.is_some() => p.focus = 0,
                Key::Right if p.countdown.is_some() => p.focus = 1,
                Key::Ok if p.countdown.is_some() => { let a = if p.focus == 0 { Action::PlayNext } else { Action::Stay }; self.act(a) }
                _ if p.countdown.is_some() => {}
                _ => self.remote(key),
            }
            return;
        }
        let (row, col) = self.focus();
        let lines = &self.page.lines;
        match key {
            Key::Left if col > 0 => self.set_col(col - 1),
            Key::Right if lines.get(row).is_some_and(|l| col + 1 < l.actions.len()) => self.set_col(col + 1),
            Key::Up if row > 0 => self.go_to(row - 1),
            Key::Down if row + 1 < lines.len() => self.go_to(row + 1),
            Key::Ok => { if let Some(a) = lines.get(row).and_then(|l| l.actions.get(col)).cloned() { self.act(a) } }
            Key::Erase => self.act(Action::Erase),
            Key::Back => self.back(),
            _ => {}
        }
    }
    fn remote(&mut self, key: Key) {
        let Some(Play { bar, focus, .. }) = self.play else { return };
        let on_video = matches!(bar, Bar::Off | Bar::Time);
        match key {
            Key::Back if on_video => self.stop(),
            Key::Back => self.rest(),
            Key::Play | Key::Forward | Key::Rewind => {
                if !on_video { self.rest(); }
                self.press(match key { Key::Play => &["ok"], Key::Forward if self.source == 2 => &ON[1..], Key::Rewind if self.source == 2 => &BACK[1..], Key::Forward => ON, _ => BACK });
                self.show(Bar::Time);
            }
            _ if self.source != 0 => {}
            Key::Ok if on_video => { self.press(&["ok"]); self.show(Bar::Time); }
            Key::Left if on_video => { self.press(&["left"]); self.show(Bar::Time); }
            Key::Right if on_video => { self.press(&["right"]); self.show(Bar::Time); }
            Key::Up | Key::Down if on_video => { self.set_col(0); self.show(Bar::Buttons); }
            // Scelta una voce il menu si chiude: da lì i tasti andrebbero al volume e ai minuti.
            Key::Ok if bar == Bar::List => { self.press(&["enter"]); self.rest(); self.show(Bar::Buttons); }
            Key::Up | Key::Down | Key::Left | Key::Right | Key::Ok if matches!(bar, Bar::Menu | Bar::List) => {
                self.press(match key { Key::Up => &["up"], Key::Down => &["down"], Key::Left => &["left"], Key::Right => &["right"], _ => &["enter"] });
                self.show(match key { Key::Down => Bar::List, Key::Up => bar, _ => Bar::Menu });
            }
            Key::Up | Key::Down => self.show(Bar::Time),
            Key::Left => { self.set_col(focus.saturating_sub(1)); self.show(Bar::Buttons); }
            Key::Right => {
                let last = self.page.lines.first().map_or(0, |l| l.actions.len().saturating_sub(1));
                self.set_col((focus + 1).min(last));
                self.show(Bar::Buttons);
            }
            Key::Ok => {
                self.show(Bar::Buttons);
                if let Some(a) = self.page.lines.first().and_then(|l| l.actions.get(focus)).cloned() { self.act(a) }
            }
            _ => {}
        }
    }
    fn show(&mut self, bar: Bar) {
        if self.source != 0 { return; }
        if let Some(p) = &mut self.play { (p.bar, p.bar_until) = (bar, now() + if bar == Bar::Time { 3000 } else { 10_000 }); }
    }
    /// Resta solo il video: il player chiude il suo menu e nasconde la sua barra.
    fn rest(&mut self) {
        if let Some(p) = &mut self.play { p.bar = Bar::Off; }
        self.send(json!({ "do": "rest" }));
    }
    fn press(&self, keys: &[&str]) { self.send(json!({ "do": "press", "keys": keys })); }
    fn go_to(&mut self, row: usize) {
        let (old, col) = self.focus();
        let grid = |r: usize| self.page.lines.get(r).is_some_and(|l| l.grid);
        let keep = (grid(old) && grid(row)).then(|| col.min(self.page.lines[row].actions.len() - 1));
        // Entrando in una scheda o tornando al menu si parte dalla voce attiva.
        let tab = (row == 0).then(|| if let Kind::Browse(b) = &self.screen().kind { Some(b.tab as usize) } else { None }).flatten();
        self.top().row = row;
        if let Some(c) = keep.or(tab) { self.set_col(c); }
    }
    fn back(&mut self) {
        let row = self.focus().0;
        if self.screens.len() > 1 { self.screens.pop(); return; }
        match &mut self.top().kind {
            Kind::Login(x) if x.field == 1 => x.field = 0,
            Kind::Browse(_) if row > 0 => self.go_to(0),
            Kind::Browse(b) if b.tab != Tab::Home => { self.act(Action::Tab(Tab::Home)); self.go_to(0); }
            _ => { self.store_play(); self.send(json!({ "do": "exit" })); }
        }
    }

    /// Dove finiscono le lettere: il testo che si sta scrivendo.
    fn typing(&mut self) -> Option<(&mut String, &mut bool)> {
        match &mut self.top().kind {
            Kind::Login(x) if !x.busy => { x.error.clear(); Some((if x.field == 0 { &mut x.name } else { &mut x.password }, &mut x.caps)) }
            Kind::NewList { name, caps, .. } => Some((name, caps)),
            Kind::Browse(b) if b.tab == Tab::Search => Some((&mut b.query, &mut b.caps)),
            _ => None,
        }
    }
    fn letter(&mut self, c: char) {
        if self.play.is_some() || c.is_control() { return; }
        if let Some((text, _)) = self.typing() { if text.chars().count() < 80 { text.push(c); } }
    }

    fn act(&mut self, action: Action) {
        match action {
            Action::None => {}
            Action::Back => self.back(),
            Action::Letter(c) => self.letter(c),
            Action::Erase => { if let Some((text, _)) = self.typing() { text.pop(); } }
            Action::Caps => { if let Some((_, caps)) = self.typing() { *caps = !*caps; } }
            Action::Done => self.done(),
            Action::Recent(q) => { if let Kind::Browse(b) = &mut self.top().kind { b.query = q; } self.find(); }
            Action::Tab(tab) => {
                let Kind::Browse(b) = &mut self.top().kind else { return };
                b.tab = tab;
                b.found = None;
                b.query.clear();
                self.top().cols.clear();
                self.set_col(tab as usize);
                self.load_tab();
            }
            Action::Lang(i) => { text::set_lang(i); self.save_settings(); }
            Action::Logout => self.logout(),
            Action::Genre(index) => {
                let name = match &self.screen().kind { Kind::Browse(Browse { genres: Load::Ready(n), .. }) => n[index].clone(), _ => return };
                self.push(Kind::Genre { index, name, shelves: Load::Loading });
                self.load_genre();
            }
            Action::Retry => match &self.screen().kind {
                Kind::Genre { .. } => self.load_genre(),
                Kind::Detail(_) => self.load_detail(),
                Kind::Browse(b) if b.found.is_some() => self.find(),
                _ => self.load_tab(),
            },
            Action::Open(title) => {
                let season = self.store.target(title.tv, title.id).0;
                self.push(Kind::Detail(Box::new(Detail { title, info: Load::Loading, season, episodes: vec![], similar: vec![] })));
                self.load_detail();
                self.sync_soon(0);
            }
            Action::Season(n) => { if let Kind::Detail(d) = &mut self.top().kind { d.season = n; d.episodes.clear(); } self.load_episodes(); }
            Action::Source => self.source = (self.source + 1) % 3,
            Action::Seen(s, e, seen) => { if let Some(x) = self.title() { self.store.set_seen(x.tv, x.id, s, e, seen); self.sync_soon(1200); } }
            Action::DropContinue => {
                if let Some(x) = self.title() {
                    self.store.drop_from_history(x.tv, x.id);
                    self.toast(tv("removed_continue", &[("name", &x.name)]));
                    self.sync_soon(1200);
                }
            }
            Action::Play { s, e, restart } => { if let Some(x) = self.title() { self.start_play(x, s, e, restart.then_some(0)); } }
            Action::PlayNext => self.play_next(),
            Action::Stay => self.stay(),
            Action::Press(keys) => self.press(keys),
            Action::Menu => { self.send(json!({ "do": "menu" })); self.show(Bar::Menu); }
            Action::PickList => { if let Some(x) = self.title() { self.push(Kind::Pick(saved_item(&x))); } }
            Action::ToggleList(id) => {
                let Kind::Pick(item) = &self.screen().kind else { return };
                let item = item.clone();
                let there = self.store.toggle_in_list(&id, item);
                let name = self.list_name(&id);
                self.toast(tv(if there { "added_to" } else { "removed_from" }, &[("name", &name)]));
                self.sync_soon(0);
            }
            Action::NewList => {
                let item = if let Kind::Pick(item) = &self.screen().kind { Some(item.clone()) } else { None };
                self.push(Kind::NewList { item, name: String::new(), caps: true });
            }
            Action::AskDelete(id) => { let name = self.list_name(&id); self.push(Kind::Confirm { list: id, name }); }
            Action::DeleteNow(id) => {
                let name = self.list_name(&id);
                self.store.change_lists(json!({ "id": id }));
                self.toast(tv("list_deleted", &[("name", &name)]));
                self.screens.pop();
                self.sync_soon(0);
            }
        }
    }
    fn list_name(&self, id: &str) -> String {
        self.store.lists.iter().find(|l| l["id"] == id).and_then(|l| l["name"].as_str()).unwrap_or_default().into()
    }
    /// Il titolo della scheda aperta, completo di immagini appena arrivano.
    fn title(&self) -> Option<Title> {
        let Kind::Detail(d) = &self.screen().kind else { return None };
        Some(match &d.info { Load::Ready(i) => tmdb::title(i, Some(d.title.tv)), _ => d.title.clone() })
    }

    /// "Fatto" sulla tastiera: accesso, nuova lista o ricerca.
    fn done(&mut self) {
        match &mut self.top().kind {
            Kind::Login(x) if x.field == 0 => { if !x.name.trim().is_empty() { x.field = 1; x.caps = false; } }
            Kind::Login(x) => {
                if x.busy { return; }
                let (name, password) = (x.name.trim().to_lowercase(), x.password.clone());
                if name.is_empty() || password.is_empty() { x.error = "login_empty".into(); return; }
                x.busy = true;
                self.run(move || cloud::login(&name, &password), |app, result| match result {
                    Ok(session) => app.enter(session),
                    Err(e) => if let Kind::Login(x) = &mut app.top().kind {
                        x.busy = false;
                        x.error = match e { LoginError::Wrong => "login_wrong", LoginError::TooMany => "login_too_many", LoginError::Offline => "login_offline" }.into();
                    },
                });
            }
            Kind::NewList { name, item, .. } => {
                if name.trim().is_empty() { return; }
                let (name, item) = (name.clone(), item.clone());
                let id = self.store.create_list(&name);
                self.screens.pop();
                if let Some(item) = item {
                    self.store.toggle_in_list(&id, item);
                    self.toast(tv("added_to", &[("name", name.trim())]));
                }
                self.sync_soon(0);
            }
            Kind::Browse(b) if b.tab == Tab::Search => self.find(),
            _ => {}
        }
    }
    fn logout(&mut self) {
        if let Ok(mut s) = self.session.try_lock() { *s = Session::default(); }
        self.session = Default::default();
        self.save_settings();
        self.sync_at = None;
        self.screens.clear();
        self.push(Kind::Login(Login::default()));
    }

    // ── Dati ──

    fn load_tab(&mut self) {
        let id = self.screen().id;
        let Kind::Browse(b) = &mut self.top().kind else { return };
        let tab = b.tab;
        b.shelves = Load::Loading;
        b.genres = Load::Loading;
        match tab {
            Tab::Lists | Tab::Account => {}
            Tab::Genres => self.run(tmdb::genre_names, move |app, r| if let Some(Kind::Browse(b)) = app.waiting(id) { b.genres = r.into(); }),
            _ => {
                let lang = text::lang();
                self.run(move || shelves(&tab_shelves(tab)), move |app, r| if let Some(Kind::Browse(b)) = app.waiting(id) { if b.tab == tab && text::lang() == lang { b.shelves = r.into(); } });
            }
        }
    }
    fn load_genre(&mut self) {
        let id = self.screen().id;
        let Kind::Genre { index, shelves: old, .. } = &mut self.top().kind else { return };
        *old = Load::Loading;
        let genre = GENRES[*index];
        self.run(move || shelves(&genre_shelves(genre)), move |app, r| if let Some(Kind::Genre { shelves, .. }) = app.waiting(id) { *shelves = r.into(); });
    }
    fn load_detail(&mut self) {
        let screen = self.screen().id;
        let Kind::Detail(d) = &mut self.top().kind else { return };
        d.info = Load::Loading;
        let (is_tv, id) = (d.title.tv, d.title.id);
        self.run(move || tmdb::details(is_tv, id), move |app, r| {
            if let Some(Kind::Detail(d)) = app.waiting(screen) {
                d.info = r.into();
                // Una stagione che non esiste più (o mai esistita) non deve lasciare la scheda vuota.
                if let Load::Ready(i) = &d.info { let all = tmdb::seasons(i); if !all.contains(&d.season) { d.season = all.first().copied().unwrap_or(1); } }
                app.load_episodes_of(screen);
            }
        });
        self.run(move || tmdb::similar(is_tv, id).unwrap_or_default(), move |app, r| if let Some(Kind::Detail(d)) = app.waiting(screen) { d.similar = r; });
    }
    fn load_episodes(&mut self) { self.load_episodes_of(self.screen().id); }
    fn load_episodes_of(&mut self, screen: u64) {
        let Some(Kind::Detail(d)) = self.waiting(screen) else { return };
        if !d.title.tv { return; }
        let (id, season) = (d.title.id, d.season);
        self.run(move || tmdb::episodes(id, season), move |app, r| {
            let current = app.store.target(true, id);
            let Some(s) = app.screens.iter_mut().find(|s| s.id == screen) else { return };
            let Kind::Detail(d) = &mut s.kind else { return };
            if d.season != season { return; }
            d.episodes = r.unwrap_or_default();
            // La riga degli episodi si apre su quello a cui sei arrivato.
            let at = if current.0 == season { d.episodes.iter().position(|e| number(&e["episode_number"]) == current.1).unwrap_or(0) } else { 0 };
            let row = 1 + matches!(&d.info, Load::Ready(i) if tmdb::seasons(i).len() > 1) as usize;
            if s.cols.len() <= row { s.cols.resize(row + 1, 0); }
            s.cols[row] = at;
        });
    }
    fn find(&mut self) {
        let id = self.screen().id;
        let Kind::Browse(b) = &mut self.top().kind else { return };
        let q = b.query.trim().to_string();
        if q.is_empty() { return; }
        b.found = Some((q.clone(), Load::Loading));
        self.store.add_search(&q);
        self.run({ let q = q.clone(); move || search::search(&q) }, move |app, r| {
            let Some(Kind::Browse(b)) = app.waiting(id) else { return };
            if b.found.as_ref().map(|f| &f.0) != Some(&q) { return; }
            b.found = Some((q, r.into()));
            // I risultati stanno sotto la tastiera (menu + 5 righe): si va lì da soli.
            if app.screen().id == id && app.play.is_none() { app.top().row = 6; app.top().cols.truncate(6); }
        });
    }

    // ── Sincronizzazione ──

    fn sync_soon(&mut self, delay: i64) {
        let at = now() + delay;
        self.sync_at = Some(self.sync_at.map_or(at, |x| x.min(at)));
    }
    fn sync(&mut self) {
        if self.syncing { self.sync_soon(1200); return; }
        if self.store.user.is_empty() || matches!(self.screens.last(), Some(Screen { kind: Kind::Login(_), .. })) { self.sync_at = None; return; }
        self.syncing = true;
        self.sync_at = None;
        let (session, user) = (self.session.clone(), self.store.user.clone());
        let (mine, todo) = (self.store.saved.clone(), self.store.todo.clone());
        self.run(move || sync_all(&mut session.lock().unwrap(), &mine, &todo).map(|x| (x, todo)), move |app, result| {
            if app.store.user != user { return; }
            app.syncing = false;
            app.save_settings();
            match result {
                Ok(((saved, lists), sent)) => {
                    app.warned = false;
                    let all = merge(&app.store.saved, &saved); // intanto si può aver guardato altro
                    if !all.same_as(&app.store.saved) { app.store.saved = all; app.store.write_saved(); }
                    app.store.lists_arrived(lists, &sent);
                }
                Err(CloudError::Expired) => { if app.play.is_some() { app.stop(); } app.logout(); }
                Err(CloudError::Offline) => {
                    if !app.warned && app.play.is_none() { app.warned = true; app.toast(t("sync_off")); }
                    app.sync_soon(60_000);
                }
            }
        });
    }

    // ── Guarda sulla TV ──

    fn can_look(&self) -> bool {
        !self.asleep && !self.store.user.is_empty() && !matches!(self.screens.last(), None | Some(Screen { kind: Kind::Login(_), .. }))
    }
    fn look_for_cast(&mut self) {
        self.looking = true;
        let (session, user, seen) = (self.session.clone(), self.store.user.clone(), self.cast_seen);
        self.run(move || cast::look(&mut session.lock().unwrap(), seen), move |app, result| {
            if app.store.user != user { return; }
            app.looking = false;
            app.look_at = now() + if app.play.is_some() && now() < app.quick_until { cast::QUICK } else { cast::LOOK_EVERY };
            // Senza rete si riprova al prossimo giro; se l'accesso è scaduto se ne accorge la sincronizzazione.
            let Ok((seen, start, order)) = result else { return };
            app.cast_seen = seen;
            if let Some(o) = order.filter(|o| o["to"] == app.me.as_str()) { app.order(&o); }
            if let Some(x) = start.filter(|_| app.can_look()) { app.play_from_phone(x); }
        });
    }
    fn play_from_phone(&mut self, x: cast::Start) {
        self.store_play();
        self.source = x.source;
        self.send(json!({ "do": "keys", "app": false }));
        self.start_play(x.title, x.s, x.e, Some(x.t));
        self.quick_until = now() + cast::QUICK_FOR;
    }
    /// Un comando del telefono (js/tv-control.js).
    fn order(&mut self, o: &Value) {
        self.got = number(&o["at"]);
        let Some(p) = &self.play else { return };
        self.quick_until = now() + cast::QUICK_FOR;
        let (what, to, paused) = (tmdb::str_of(o, &["do"]), number(&o["t"]), p.paused);
        match what {
            "next" => { if matches!(p.next, Some(Some(_))) { self.play_next() } return }
            "stop" => { self.stop(); return }
            _ if !self.drives() => return,
            _ => {}
        }
        if p.countdown.is_some() { self.stay(); }
        // Le frecce del player valgono solo se il suo menu è chiuso.
        if self.play.as_ref().is_some_and(|p| matches!(p.bar, Bar::Menu | Bar::List)) { self.rest(); }
        match what {
            "seek" => self.seek(to),
            "pause" | "play" if (what == "pause") != paused => {
                self.press(&["ok"]);
                if let Some(p) = &mut self.play {
                    p.paused = !paused; // finché non lo dice il player
                    if (to as f64 - p.t).abs() > 8.0 { self.seek(to); }
                }
            }
            _ => {}
        }
        self.show(Bar::Time);
    }
    /// Fonti che si possono comandare: la terza solo da quando dice il minuto, prima ha una sua schermata.
    fn drives(&self) -> bool { self.source == 0 || self.source == 2 && self.play.as_ref().is_some_and(|p| p.d > 0.0) }
    /// Vicino si va con le frecce, lontano si riapre il player dal minuto giusto.
    fn seek(&mut self, to: i64) {
        let Some(p) = &mut self.play else { return };
        // La terza fonte non parte da un minuto scelto: lì si va sempre con le frecce.
        let step = if self.source == 2 { 10.0 } else { 5.0 };
        let steps = ((to as f64 - p.t) / step).round() as i64;
        if self.source == 2 || steps.abs() <= 12 || p.paused && steps.abs() <= 60 {
            p.t = (p.t + steps as f64 * step).max(0.0);
            let keys = vec![if steps < 0 { "left" } else { "right" }; steps.unsigned_abs() as usize];
            if !keys.is_empty() { self.press(&keys); }
            return;
        }
        p.t = to as f64;
        p.armed = true;
        let (title, s, e) = (p.title.clone(), p.s, p.e);
        self.store_play();
        self.start_play(title, s, e, Some(to));
    }
    /// Racconta al telefono cosa si sta guardando. Fermo o fuori dallo schermo: niente.
    fn tell_phone(&mut self) {
        if self.telling || self.store.user.is_empty() { return; }
        let state = self.play.as_ref().filter(|_| !self.asleep).map(|p| json!({
            "by": self.me, "at": now(), "got": self.got, "type": if p.title.tv { "tv" } else { "movie" }, "id": p.title.id, "s": p.s, "e": p.e,
            "name": p.name, "t": p.t as i64, "d": p.d as i64, "paused": p.paused, "ours": self.drives(), "next": matches!(p.next, Some(Some(_))),
        }));
        if !cast::must_tell(self.told.as_ref(), state.as_ref()) { return; }
        self.telling = true;
        let (session, user, me) = (self.session.clone(), self.store.user.clone(), self.me.clone());
        let sent = state.clone();
        self.run(move || cast::tell(&mut session.lock().unwrap(), &me, sent.as_ref()), move |app, result| {
            if app.store.user != user { return; }
            app.telling = false;
            if result.is_ok() { app.told = state; }
        });
    }

    // ── Player ──

    fn start_play(&mut self, title: Title, s: i64, e: i64, from: Option<i64>) {
        self.count += 1;
        let (id, video) = (self.count, self.store.video(title.tv, title.id, s, e));
        let start_at = from.unwrap_or(video.resume_at);
        let url = source_url(self.source, title.tv, title.id, s, e, start_at);
        let name = if title.tv { format!("{}, {}", title.name, tv("ep_short", &[("s", &s.to_string()), ("e", &e.to_string())])) } else { title.name.clone() };
        self.send(json!({ "do": "play", "html": player_page(id, &url, self.source == 0), "keys": self.source == 0 }));
        self.play = Some(Play {
            id, name, s, e, t: if self.source == 0 { start_at as f64 } else { 0.0 }, d: if self.source == 0 { video.d } else { 0.0 }, start_at, armed: start_at == 0, first_event: 0, saved_at: 0, finished: false, next: None,
            episode: String::new(), runtime: 0.0, countdown: None, hint_until: now() + 7000, focus: 0, bar: Bar::Off, bar_until: 0, paused: false, title: title.clone(),
        });
        self.run(move || {
            let info = tmdb::details(title.tv, title.id)?;
            if !title.tv { return Ok((number(&info["runtime"]), String::new(), None)); }
            let all = tmdb::episodes(title.id, s)?;
            let ep = all.iter().find(|x| number(&x["episode_number"]) == e).cloned().unwrap_or_default();
            Ok((number(&ep["runtime"]), tmdb::str_of(&ep, &["name"]).to_string(), tmdb::next_episode(title.id, &tmdb::seasons(&info), s, e)?))
        }, move |app, r: Result<_, Fail>| {
            let Some(p) = app.play.as_mut().filter(|p| p.id == id) else { return };
            if let Ok((minutes, episode, next)) = r { p.runtime = minutes as f64 * 60.0; p.episode = episode; p.next = Some(next); }
            // Finito prima di sapere cosa viene dopo.
            if p.finished { p.finished = false; app.finish(); } else { app.remember(None); app.sync_soon(1200); }
        });
    }
    fn stop(&mut self) {
        self.store_play();
        self.play = None;
        self.send(json!({ "do": "stop" }));
        self.sync_soon(0);
        // La scheda aperta segue l'episodio a cui si è arrivati.
        if let Some(x) = self.title() {
            let season = self.store.target(x.tv, x.id).0;
            let Kind::Detail(d) = &mut self.top().kind else { return };
            if x.tv && d.season != season { d.season = season; d.episodes.clear(); }
            self.top().row = 0;
            self.set_col(0);
            self.load_episodes();
        }
    }
    fn stay(&mut self) {
        if let Some(p) = &mut self.play { p.countdown = None; }
        self.send(json!({ "do": "keys", "app": false }));
    }
    fn play_next(&mut self) {
        self.store_play();
        let Some(Play { title, next: Some(Some(next)), .. }) = self.play.take() else { return };
        self.send(json!({ "do": "keys", "app": false }));
        self.start_play(title, next.s, next.e, None);
    }

    fn player_events(&mut self, v: &Value) {
        if self.play.as_ref().map(|p| p.id) != v["id"].as_u64() || self.source == 1 { return; }
        for x in tmdb::list(&v["events"]) {
            let number = |n: &str| x[n].as_f64().or_else(|| x[n].as_str()?.parse().ok());
            self.on_player(x["event"].as_str().unwrap_or(""), number("time"), number("duration").unwrap_or(0.0));
        }
    }
    fn on_player(&mut self, event: &str, time: Option<f64>, duration: f64) {
        let Some(p) = &mut self.play else { return };
        if self.source == 2 {
            // Serve al telefono e non si salva: qui si riparte sempre dall'inizio e coprirebbe il minuto di VixSrc.
            let Some(time) = time.filter(|_| duration > 0.0) else { return };
            let playing = event == "timeupdate" || event == "play";
            // I suoi pulsanti restano sul video finché non passa un puntatore.
            if playing && (p.d == 0.0 || p.paused) { self.send(json!({ "do": "hover" })); }
            let Some(p) = &mut self.play else { return };
            if playing || event == "pause" { p.paused = !playing; }
            (p.t, p.d) = (time, duration);
            return;
        }
        match event { "pause" | "ended" => p.paused = true, "play" => p.paused = false, _ => {} }
        // Alcuni eventi arrivano senza minuto: per la pausa e la fine basta l'ultimo conosciuto.
        if time.is_none() && !(event == "ended" || event == "pause" && p.armed) { return; }
        let time = time.unwrap_or(p.t);
        let d = [duration, p.d, p.runtime].into_iter().find(|d| *d > 0.0).unwrap_or(0.0);
        if d == 0.0 { return; }
        if event == "ended" {
            (p.armed, p.t, p.d) = (true, d, d);
            self.store_play();
            self.finish();
            self.sync_soon(300);
            if let Some(p) = &mut self.play {
                if matches!(p.next, Some(Some(_))) && p.countdown.is_none() {
                    (p.countdown, p.focus, p.bar) = (Some(now() + 8000), 0, Bar::Off);
                    self.send(json!({ "do": "keys", "app": true }));
                }
            }
            return;
        }
        let now = now();
        if !p.armed {
            if p.first_event == 0 { p.first_event = now; }
            // Arrivato al punto salvato, oppure chi guarda ha scelto davvero un altro minuto.
            if time >= p.start_at as f64 - 10.0 || now - p.first_event > 15_000 { p.armed = true } else { return }
        }
        if time < 1.0 { return; }
        (p.t, p.d) = (time, d);
        let important = event == "pause" || event == "seeked";
        let was = p.finished;
        if important || now - p.saved_at > 5000 {
            p.saved_at = now;
            self.store_play();
            self.sync_soon(if important { 800 } else { 30_000 });
        }
        if is_finished(time, d) { self.finish() }
        else if was { if let Some(p) = &mut self.play { p.finished = false; } self.remember(None); } // tornato indietro dopo i titoli di coda
    }
    fn store_play(&mut self) {
        if self.source != 0 { return; }
        if let Some(p) = &self.play {
            if p.armed && p.t >= 1.0 && p.d > 0.0 { self.store.save_video(p.title.tv, p.title.id, p.s, p.e, p.t, p.d); }
        }
    }
    /// Mette questo titolo in cima a "Continua a guardare", sull'episodio in corso o sul prossimo.
    fn remember(&mut self, next: Option<&Next>) {
        let Some(p) = &self.play else { return };
        let mut item = saved_item(&p.title);
        if p.title.tv {
            let (s, e, name) = next.map_or((p.s, p.e, &p.episode), |n| (n.s, n.e, &n.name));
            item["season"] = s.into();
            item["episode"] = e.into();
            item["epname"] = name.as_str().into();
            if next.is_some() { item["next"] = true.into(); }
        }
        self.store.put_in_history(item);
    }
    /// Visto fino ai titoli di coda: si passa all'episodio dopo, o si toglie il titolo se è finito.
    fn finish(&mut self) {
        let Some(p) = &mut self.play else { return };
        if std::mem::replace(&mut p.finished, true) { return; }
        let (is_tv, id, next) = (p.title.tv, p.title.id, p.next.clone());
        match next {
            Some(Some(n)) => self.remember(Some(&n)),
            Some(None) => self.store.drop_from_history(is_tv, id),
            None if !is_tv => self.store.drop_from_history(is_tv, id),
            None => {}
        }
    }
}

fn sync_all(session: &mut Session, mine: &Saved, todo: &[Value]) -> Result<(Saved, Vec<Value>), CloudError> {
    let (mut all, mut lists) = (Saved::default(), vec![]);
    session.update("history", |doc| {
        let there = doc.map(Saved::from_doc).unwrap_or_default();
        all = merge(mine, &there);
        (!all.same_as(&there)).then(|| all.to_doc())
    })?;
    session.update("playlists", |doc| {
        lists = Store::lists_for_cloud(doc, todo);
        (!todo.is_empty()).then(|| cast::lists_doc(doc, &lists))
    })?;
    Ok((all, lists))
}

// ── Righe del catalogo ──

type Row = (String, String, Option<bool>, Vec<(&'static str, String)>, bool);
fn row(name: &str, path: &str, tv: Option<bool>) -> Row { (t(name), path.into(), tv, vec![], false) }
fn top10(name: &str, path: &str, tv: Option<bool>) -> Row { (t(name), path.into(), tv, vec![], true) }

/// Usciti negli ultimi sei mesi, i più seguiti prima.
fn recent(tv: bool) -> Vec<(&'static str, String)> {
    let (from, to) = if tv { ("first_air_date.gte", "first_air_date.lte") } else { ("primary_release_date.gte", "primary_release_date.lte") };
    vec![(from, tmdb::date_of(now() - 180 * 86_400_000)), (to, tmdb::today()), ("sort_by", "popularity.desc".into())]
}
fn tab_shelves(tab: Tab) -> Vec<Row> {
    let region = || vec![("region", text::code()[3..].to_string())];
    match tab {
        Tab::Movies => vec![
            top10("top10_movies", "/trending/movie/day", Some(false)), row("popular_movies", "/movie/popular", Some(false)),
            (t("now_playing"), "/movie/now_playing".into(), Some(false), region(), false), row("top_movies", "/movie/top_rated", Some(false)),
            (t("upcoming"), "/movie/upcoming".into(), Some(false), region(), false), (t("recent_movies"), "/discover/movie".into(), Some(false), recent(false), false),
        ],
        Tab::Shows => vec![
            top10("top10_shows", "/trending/tv/day", Some(true)), row("popular_shows", "/tv/popular", Some(true)), row("on_air", "/tv/on_the_air", Some(true)),
            row("top_shows", "/tv/top_rated", Some(true)), row("airing_today", "/tv/airing_today", Some(true)), (t("recent_shows"), "/discover/tv".into(), Some(true), recent(true), false),
        ],
        Tab::Search => vec![top10("top10_shows", "/trending/tv/day", Some(true)), top10("top10_movies", "/trending/movie/day", Some(false))],
        _ => vec![
            top10("top10", "/trending/all/day", None), row("trending", "/trending/all/week", None), row("popular_movies", "/movie/popular", Some(false)),
            row("popular_shows", "/tv/popular", Some(true)), row("top_movies", "/movie/top_rated", Some(false)), row("top_shows", "/tv/top_rated", Some(true)),
        ],
    }
}
fn genre_shelves(genre: (u64, u64)) -> Vec<Row> {
    let mut rows = vec![];
    for (id, tv, popular, top, latest) in [(genre.0, false, "popular_movies", "top_movies", "recent_movies"), (genre.1, true, "popular_shows", "top_shows", "recent_shows")] {
        if id == 0 { continue; }
        let path = format!("/discover/{}", kind(tv));
        let with = |more: Vec<(&'static str, String)>| [vec![("with_genres", id.to_string())], more].concat();
        rows.push((t(popular), path.clone(), Some(tv), with(vec![("sort_by", "popularity.desc".into())]), false));
        rows.push((t(top), path.clone(), Some(tv), with(vec![("sort_by", "vote_average.desc".into()), ("vote_count.gte", "300".into())]), false));
        rows.push((t(latest), path, Some(tv), with(recent(tv)), false));
    }
    rows
}
/// Tutte le righe insieme. Quelle che non arrivano si saltano; se non ne arriva nessuna è un errore.
fn shelves(rows: &[Row]) -> Result<Vec<Shelf>, Fail> {
    let found: Vec<Shelf> = std::thread::scope(|scope| {
        let jobs: Vec<_> = rows.iter().map(|(name, path, tv, params, ranked)| scope.spawn(move || {
            let params: Vec<(&str, &str)> = params.iter().map(|(k, v)| (*k, v.as_str())).collect();
            let mut items = titles(path, *tv, &params).ok()?;
            if *ranked { items.truncate(10); }
            Some(Shelf { name: name.clone(), items, ranked: *ranked })
        })).collect();
        jobs.into_iter().filter_map(|j| j.join().ok().flatten()).filter(|s| !s.items.is_empty()).collect()
    });
    if found.is_empty() { Err(Fail::Offline) } else { Ok(found) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{net::encode, store::{self, id_of}};
    fn app(name: &str) -> (App, Receiver<String>, Receiver<Msg>) {
        let ((tx, rx), (out, screen)) = (channel(), channel());
        let mut a = App::new(tx, out, store::tests::temp(name));
        a.push(Kind::Browse(Browse { tab: Tab::Lists, shelves: Load::Loading, genres: Load::Loading, query: String::new(), caps: false, found: None }));
        a.render();
        (a, screen, rx)
    }
    fn playing(a: &mut App, next: Option<Option<Next>>, resume: i64) {
        let title = Title { tv: true, id: 7, name: "Show".into(), ..Default::default() };
        a.play = Some(Play { id: 1, title, name: "Show".into(), s: 1, e: 2, t: resume as f64, d: 0.0, start_at: resume, armed: resume == 0, first_event: 0, saved_at: 0, finished: false, next, episode: "Two".into(), runtime: 0.0, countdown: None, hint_until: 0, focus: 0, bar: Bar::Off, bar_until: 0, paused: false });
    }
    fn next() -> Option<Option<Next>> { Some(Some(Next { s: 1, e: 3, name: "Three".into() })) }

    #[test]
    fn sources_are_the_ones_of_the_site() {
        assert!([VIDSRC, SMASHY].iter().all(|s| PLAYER.contains(s)) && PLAYER.contains("primaryColor: '8e7cff', secondaryColor: '191b2e'"));
        assert_eq!(source_url(0, true, 5, 1, 2, 90), "https://vixsrc.to/tv/5/1/2?lang=it&autoplay=true&primaryColor=8e7cff&secondaryColor=191b2e&startAt=90");
        assert_eq!(source_url(2, false, 5, 0, 0, 90), "https://embed.smashystream.com/playere.php?tmdb=5");
    }
    #[test]
    fn times_before_the_saved_point_are_ignored() {
        let (mut a, _s, _r) = app("armed");
        a.store.save_video(true, 7, 1, 2, 1000.0, 2700.0);
        playing(&mut a, next(), 997);
        a.on_player("time", Some(3.0), 2700.0);
        assert_eq!(a.store.video(true, 7, 1, 2).t, 1000.0);
        a.on_player("time", Some(998.0), 2700.0);
        a.on_player("pause", Some(1200.0), 2700.0);
        assert_eq!(a.store.video(true, 7, 1, 2).t, 1200.0);
    }
    #[test]
    fn the_end_leads_to_the_next_episode() {
        let (mut a, _s, _r) = app("end");
        playing(&mut a, next(), 0);
        a.on_player("time", Some(2690.0), 2700.0);
        assert_eq!(a.store.target(true, 7), (1, 3));
        a.on_player("time", Some(500.0), 2700.0); // tornato indietro
        assert_eq!(a.store.target(true, 7), (1, 2));
        a.on_player("ended", None, 0.0);
        assert!(a.play.as_ref().unwrap().countdown.is_some() && a.store.video(true, 7, 1, 2).seen);
        a.key(Key::Back);
        assert!(a.play.as_ref().is_some_and(|p| p.countdown.is_none())); // il primo Indietro ferma solo il conto
        a.key(Key::Back);
        assert!(a.play.is_none());
    }
    #[test]
    fn the_last_episode_leaves_continue_watching() {
        let (mut a, _s, _r) = app("last");
        playing(&mut a, Some(None), 0);
        a.remember(None);
        a.on_player("ended", Some(2700.0), 2700.0);
        assert!(a.store.saved.history.is_empty() && a.play.as_ref().unwrap().countdown.is_none());
    }
    #[test]
    fn a_title_from_the_phone_replaces_the_one_playing() {
        let (mut a, screen, _r) = app("phone");
        playing(&mut a, next(), 0);
        a.on_player("pause", Some(300.0), 2700.0);
        a.source = 2;
        a.play_from_phone(cast::Start { title: Title { id: 9, name: "Film".into(), ..Default::default() }, s: 0, e: 0, t: 597, source: 0 });
        assert_eq!(a.store.video(true, 7, 1, 2).t, 300.0);
        assert!(a.play.as_ref().is_some_and(|p| p.title.id == 9 && p.start_at == 597 && !p.armed));
        assert!(screen.try_iter().any(|c| c.contains("movie/9?") && c.contains("startAt=597")));
        a.play_from_phone(cast::Start { title: Title { id: 9, ..Default::default() }, s: 0, e: 0, t: 0, source: 2 });
        assert!(screen.try_iter().any(|c| c.contains("smashystream") && c.contains("\"keys\":false")));
    }
    #[test]
    fn the_phone_drives_the_player() {
        let (mut a, screen, _r) = app("orders");
        playing(&mut a, next(), 0);
        a.on_player("time", Some(300.0), 2700.0);
        let sent = || screen.try_iter().collect::<String>();
        sent();
        a.order(&json!({ "at": 1, "do": "pause", "t": 301 }));
        assert!(sent().contains("[\"ok\"]") && a.play.as_ref().unwrap().paused && a.got == 1);
        a.order(&json!({ "at": 2, "do": "pause", "t": 301 })); // già in pausa
        assert!(!sent().contains("press"));
        a.order(&json!({ "at": 3, "do": "play", "t": 301 }));
        a.order(&json!({ "at": 4, "do": "seek", "t": 310 }));
        assert!(sent().contains("[\"right\",\"right\"]"));
        a.order(&json!({ "at": 5, "do": "seek", "t": 1500 }));
        assert!(sent().contains("startAt=1500") && a.store.video(true, 7, 1, 2).t == 1500.0);
        a.order(&json!({ "at": 6, "do": "stop" }));
        assert!(a.play.is_none());
    }
    #[test]
    fn the_remote_drives_the_player_through_our_bar() {
        let (mut a, screen, _r) = app("bar");
        playing(&mut a, next(), 0);
        a.on_player("time", Some(300.0), 2700.0);
        let bar = |a: &App| a.play.as_ref().unwrap().bar;
        let go = |a: &mut App, k: Key| { a.key(k); a.render(); screen.try_iter().filter(|c| !c.contains("\"page\"") && !c.contains("\"focus\"")).collect::<String>() };
        assert!(go(&mut a, Key::Right).contains("[\"right\"]") && bar(&a) == Bar::Time);
        assert_eq!(go(&mut a, Key::Down), "");
        go(&mut a, Key::Right); go(&mut a, Key::Right);
        assert!(go(&mut a, Key::Ok).contains("[\"right\",\"right\"]") && bar(&a) == Bar::Buttons); // +10
        go(&mut a, Key::Right);
        assert!(go(&mut a, Key::Ok).contains("menu") && bar(&a) == Bar::Menu);
        assert!(go(&mut a, Key::Down).contains("[\"down\"]"));
        let chosen = go(&mut a, Key::Ok);
        assert!(chosen.contains("[\"enter\"]") && chosen.contains("rest") && bar(&a) == Bar::Buttons);
        assert!(go(&mut a, Key::Back).contains("rest") && bar(&a) == Bar::Off && a.page.html.is_empty());
        // In pausa resta in vista, poi se ne va da sola.
        a.on_player("pause", Some(300.0), 2700.0); a.render();
        assert!(a.page.html.contains("controls"));
        a.on_player("play", None, 0.0);
        a.key(Key::Down);
        a.play.as_mut().unwrap().bar_until = 1;
        a.tick(); a.render();
        assert!(bar(&a) == Bar::Off && a.page.html.is_empty());
        a.key(Key::Back);
        assert!(a.play.is_none());
    }
    #[test]
    fn unknown_next_episode_keeps_the_title() {
        let (mut a, _s, _r) = app("unknown");
        playing(&mut a, None, 0);
        a.remember(None);
        a.on_player("ended", Some(2700.0), 2700.0);
        assert_eq!(a.store.target(true, 7), (1, 2));
    }
    #[test]
    fn remote_moves_and_writes_a_list() {
        let (mut a, screen, _r) = app("remote");
        a.key(Key::Down); a.render();
        a.key(Key::Ok); a.render(); // Crea lista
        for k in [Key::Right, Key::Ok, Key::Down, Key::Ok] { a.key(k); a.render(); } // B, poi L sotto
        assert!(matches!(&a.screen().kind, Kind::NewList { name, .. } if name == "BL"));
        a.act(Action::Done); a.render();
        assert_eq!(a.store.lists[0]["name"], "BL");
        a.key(Key::Back); a.render();
        assert_eq!(a.focus().0, 0);
        a.act(Action::Tab(Tab::Account)); a.render();
        assert!(screen.try_iter().last().unwrap().contains("Logout") || a.page.html.contains("Esci"));
    }
    #[test]
    fn leaving_is_only_from_the_menu_of_home() {
        let (mut a, screen, _r) = app("exit");
        a.top().row = 0;
        if let Kind::Browse(b) = &mut a.top().kind { b.tab = Tab::Home; }
        a.key(Key::Back);
        assert!(screen.try_iter().last().unwrap().contains("exit"));
    }
    #[test]
    fn titles_cannot_inject_html() {
        let (mut a, _s, _r) = app("esc");
        a.store.lists = vec![json!({"id":"x","name":"<script>","items":[{"id":1,"type":"movie","title":"<img onerror=x>"}]})];
        a.render();
        assert!(!a.page.html.contains("<script>") && !a.page.html.contains("<img onerror"));
        assert_eq!(id_of(&a.store.lists[0]["items"][0]), 1);
    }
    #[test]
    fn genre_names_with_accents_are_encoded() { assert_eq!(encode("à b"), "%C3%A0%20b"); }
}
