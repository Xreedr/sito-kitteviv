//! Dalle schermate all'HTML. Ogni elemento che si può scegliere porta con sé la sua azione:
//! il telecomando si muove tra righe e colonne di azioni, la pagina disegna soltanto.
use crate::app::{Action, App, Bar, BACK, ON, Browse, Detail, Kind, Load, Shelf, Tab};
use crate::store::{id_of, number, Video};
use crate::text::{lang, t, tn, tv, LANGS};
use crate::tmdb::{image, is_out, list, str_of, Title};
use serde_json::Value;

#[derive(Default)]
pub struct Line {
    pub actions: Vec<Action>,
    pub grid: bool, // in una griglia salendo e scendendo si resta nella stessa colonna
}
#[derive(Default)]
pub struct Page {
    pub html: String,
    pub lines: Vec<Line>,
}

pub fn esc(s: &str) -> String {
    s.chars().fold(String::with_capacity(s.len()), |mut out, c| {
        match c {
            '&' => out += "&amp;",
            '<' => out += "&lt;",
            '>' => out += "&gt;",
            '"' => out += "&quot;",
            '\'' => out += "&#39;",
            c => out.push(c),
        }
        out
    })
}
pub fn clock(seconds: f64) -> String {
    let s = seconds as i64;
    if s >= 3600 { format!("{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60) } else { format!("{}:{:02}", s / 60, s % 60) }
}
fn time_left(v: &Video) -> String {
    tn("min_left", (((v.d - v.t) / 60.0).ceil() as i64).max(1))
}
fn bar(ratio: f64) -> String {
    if ratio > 0.0 { format!("<i class=bar><b style=\"width:{:.1}%\"></b></i>", ratio * 100.0) } else { String::new() }
}

impl Page {
    fn open(&mut self, class: &str, title: &str, grid: bool) {
        self.html += &format!("<section class=\"sec {class}\" data-r={}>", self.lines.len());
        if !title.is_empty() { self.html += &format!("<h2>{}</h2>", esc(title)); }
        self.html += "<div class=track>";
        self.lines.push(Line { grid, ..Default::default() });
    }
    fn item(&mut self, action: Action, class: &str, inner: &str) {
        let r = self.lines.len() - 1;
        let line = &mut self.lines[r].actions;
        self.html += &format!("<div class=\"f {class}\" id=f{r}_{}>{inner}</div>", line.len());
        line.push(action);
    }
    fn close(&mut self) {
        self.html += "</div></section>";
        if self.lines.last().is_some_and(|l| l.actions.is_empty()) { self.lines.pop(); }
    }
    fn button(&mut self, action: Action, label: &str, main: bool) {
        self.item(action, if main { "btn main" } else { "btn" }, &esc(label));
    }
    fn note(&mut self, class: &str, text: &str) {
        self.html += &format!("<p class=\"{class}\">{}</p>", esc(text));
    }
    fn posters(&mut self, title: &str, items: &[Title], ranked: bool) {
        if items.is_empty() { return; }
        self.open(if ranked { "ranked" } else { "" }, title, false);
        for (i, x) in items.iter().enumerate() {
            let number = if ranked { format!("<em>{}</em>", i + 1) } else { String::new() };
            self.item(Action::Open(x.clone()), "card", &(number + &cover(&image(&x.poster, "w342"), &x.name)));
        }
        self.close();
    }
    fn failed(&mut self) {
        self.open("center", "", false);
        self.html += &format!("<p class=note>{}</p>", esc(&t("page_error")));
        self.button(Action::Retry, &t("retry"), true);
        self.close();
    }
}

/// Il titolo è già stampato sulla locandina: si scrive solo quando la locandina manca.
fn cover(poster: &str, name: &str) -> String {
    if poster.is_empty() { format!("<span class=\"pic empty\"><span>{}</span></span>", esc(name)) }
    else { format!("<span class=pic><img data-src=\"{}\"></span>", esc(poster)) }
}
fn saved_title(x: &Value) -> Title {
    // Nelle liste ci sono indirizzi completi: qui serve solo la parte finale.
    let tail = |url: &str| url.rfind('/').map(|i| url[i..].to_string()).unwrap_or_default();
    Title { tv: x["type"] == "tv", id: id_of(x), name: str_of(x, &["title"]).into(), poster: tail(str_of(x, &["poster"])), backdrop: tail(str_of(x, &["backdrop"])), ..Default::default() }
}

pub fn draw(app: &App) -> Page {
    let mut p = Page::default();
    if let Some(play) = &app.play {
        if let (Some(at), Some(Some(next))) = (play.countdown, &play.next) {
            p.html += &format!("<div class=upnext><h2>{}</h2><p>{}</p><div class=sec data-r=0><div class=track>",
                esc(if next.name.is_empty() { &play.name } else { &next.name }), esc(&tv("next_in", &[("n", &left(at).to_string())])));
            p.lines.push(Line::default());
            p.button(Action::PlayNext, &t("play_now"), true);
            p.button(Action::Stay, &t("stay"), false);
            p.html += "</div></div></div>";
            return p;
        }
        if app.source == 0 && (play.bar != Bar::Off || play.paused) {
            p.html += &format!("<div class=controls><i class=bar><b style=\"width:{:.2}%\"></b></i><div class=\"sec top\" data-r=0><div class=track>", if play.d > 0.0 { play.t / play.d * 100.0 } else { 0.0 });
            p.lines.push(Line::default());
            p.button(Action::Press(&["ok"]), &t(if play.paused { "bar_play" } else { "bar_pause" }), false);
            p.button(Action::Press(BACK), "−10 s", false);
            p.button(Action::Press(ON), "+10 s", false);
            p.html += &format!("<span class=time>{} / {}</span>", clock(play.t), clock(play.d));
            p.item(Action::Menu, if matches!(play.bar, Bar::Menu | Bar::List) { "btn now" } else { "btn" }, &esc(&t("bar_menu")));
            if matches!(play.next, Some(Some(_))) { p.button(Action::PlayNext, &t("next_episode"), false); }
            p.html += "</div></div></div>";
        }
        if play.hint_until > 0 {
            p.html += &format!("<div class=hint><strong>{}</strong><span>{}</span><span>{}</span></div>", esc(&play.name), esc(&t(if app.source == 0 { "remote" } else { "pointer" })), esc(&t("exit_player")));
        }
        return p;
    }
    match &app.screen().kind {
        Kind::Login(x) => {
            p.html += &format!("<div class=login><img class=logo src=kitteviv.svg><h1>{}</h1>", esc(&t("login_title")));
            let secret: String = { let n = x.password.chars().count(); x.password.chars().enumerate().map(|(i, c)| if i + 1 == n { c } else { '•' }).collect() };
            for (i, (label, text)) in [(t("username"), &x.name), (t("password"), &secret)].into_iter().enumerate() {
                p.html += &format!("<div class=\"field{}\"><small>{}</small><span>{}</span></div>", if i == x.field { " now" } else { "" }, esc(&label), esc(text));
            }
            let state = if x.busy { t("entering") } else if !x.error.is_empty() { t(&x.error) } else { t("private_site") };
            p.note(if x.error.is_empty() || x.busy { "note" } else { "note bad" }, &state);
            p.html += "</div><div class=side>";
            keyboard(&mut p, x.caps, true, &t(if x.field == 0 { "done" } else { "enter" }));
            p.html += "</div>";
        }
        Kind::NewList { name, caps, .. } => {
            p.html += &format!("<h1>{}</h1><div class=\"field now wide\"><span>{}</span></div>", esc(&t("list_name")), esc(name));
            keyboard(&mut p, *caps, false, &t("create_list"));
        }
        Kind::Browse(b) => browse(app, b, &mut p),
        Kind::Genre { name, shelves, .. } => {
            p.html += &format!("<h1>{}</h1>", esc(name));
            shelf_rows(&mut p, shelves);
        }
        Kind::Detail(d) => detail(app, d, &mut p),
        Kind::Pick(item) => {
            p.html += &format!("<h1>{}</h1>", esc(&t("add_to_list")));
            p.note("note", str_of(item, &["title"]));
            for l in &app.store.lists {
                let id = str_of(l, &["id"]);
                let there = app.store.in_list(id, item["type"] == "tv", id_of(item));
                p.open("stack", "", true);
                p.item(Action::ToggleList(id.into()), "btn long", &format!("{}<u>{}</u>", esc(str_of(l, &["name"])), if there { "✓" } else { "" }));
                p.close();
            }
            p.open("stack", "", true);
            p.button(Action::NewList, &t("create_list"), app.store.lists.is_empty());
            p.close();
        }
        Kind::Confirm { list: id, name } => {
            p.html += &format!("<h1>{}</h1>", esc(&t("delete_list")));
            p.note("note", name);
            p.open("", "", false);
            p.button(Action::Back, &t("back"), true);
            p.button(Action::DeleteNow(id.clone()), &t("delete_list"), false);
            p.close();
        }
    }
    p
}

pub fn left(deadline: i64) -> i64 {
    ((deadline - crate::net::now() + 999) / 1000).max(0)
}

const LETTERS: [&str; 4] = ["abcdefghij", "klmnopqrst", "uvwxyz.-_@", "1234567890"];
const SYMBOLS: &str = "!?#$%&*+=/";
fn keyboard(p: &mut Page, caps: bool, symbols: bool, done: &str) {
    for row in LETTERS.into_iter().chain(symbols.then_some(SYMBOLS)) {
        p.open("keys top", "", true);
        for c in row.chars() {
            let c = if caps { c.to_ascii_uppercase() } else { c };
            p.item(Action::Letter(c), "key", &esc(&c.to_string()));
        }
        p.close();
    }
    p.open("keys top", "", false);
    p.item(Action::Caps, if caps { "key wide now" } else { "key wide" }, &esc(&t("capitals")));
    p.item(Action::Letter(' '), "key wide", &esc(&t("space")));
    p.item(Action::Erase, "key wide", &esc(&t("erase")));
    p.item(Action::Done, "key wide main", &esc(done));
    p.close();
}

fn shelf_rows(p: &mut Page, shelves: &Load<Vec<Shelf>>) {
    match shelves {
        Load::Loading => p.html += "<div class=wait></div>",
        Load::Failed => p.failed(),
        Load::Ready(all) => all.iter().for_each(|s| p.posters(&s.name, &s.items, s.ranked)),
    }
}

fn browse(app: &App, b: &Browse, p: &mut Page) {
    p.open("nav top", "", false);
    p.html += "<img class=logo src=kitteviv.svg>";
    for (tab, name) in [(Tab::Home, "home"), (Tab::Movies, "movies"), (Tab::Shows, "shows"), (Tab::Genres, "genres"), (Tab::Lists, "lists"), (Tab::Search, "search_page"), (Tab::Account, "account")] {
        p.item(Action::Tab(tab), if tab == b.tab { "tab now" } else { "tab" }, &esc(&t(name)));
    }
    p.close();
    match b.tab {
        Tab::Home | Tab::Movies | Tab::Shows => {
            if let Load::Ready(all) = &b.shelves {
                if let Some(x) = all.iter().flat_map(|s| &s.items).find(|x| !x.backdrop.is_empty() && !x.overview.is_empty()) {
                    p.html += &format!("<div class=hero style=\"background-image:url('{}')\"><div><h1>{}</h1><p>{}</p>", esc(&image(&x.backdrop, "w1280")), esc(&x.name), esc(&x.overview));
                    p.open("top", "", false);
                    p.button(Action::Open(x.clone()), &t("details"), true);
                    p.close();
                    p.html += "</div></div>";
                }
            }
            if b.tab == Tab::Home { continue_row(app, p); }
            shelf_rows(p, &b.shelves);
        }
        Tab::Genres => match &b.genres {
            Load::Loading => p.html += "<div class=wait></div>",
            Load::Failed => p.failed(),
            Load::Ready(names) => {
                let all: Vec<(usize, &String)> = names.iter().enumerate().filter(|x| !x.1.is_empty()).collect();
                for four in all.chunks(4) {
                    p.open("tiles", "", true);
                    for (i, name) in four { p.item(Action::Genre(*i), "tile", &esc(name)); }
                    p.close();
                }
            }
        },
        Tab::Lists => {
            if app.store.lists.is_empty() { p.note("note", &t("no_lists")); }
            for l in &app.store.lists {
                let items = list(&l["items"]);
                p.open("", str_of(l, &["name"]), false);
                if items.is_empty() { p.html += &format!("<p class=note>{}</p>", esc(&t("empty_list"))); }
                for x in items { p.item(Action::Open(saved_title(x)), "card", &cover(&sized(str_of(x, &["poster"])), str_of(x, &["title"]))); }
                p.item(Action::AskDelete(str_of(l, &["id"]).into()), "card act", &format!("<span class=\"pic empty\"><span>{}</span></span>", esc(&t("delete_list"))));
                p.close();
            }
            p.open("", "", false);
            p.button(Action::NewList, &t("create_list"), app.store.lists.is_empty());
            p.close();
        }
        Tab::Search => {
            p.html += &format!("<div class=\"field now wide\"><small>{}</small><span>{}</span></div>", esc(&t("search")), esc(&b.query));
            keyboard(p, b.caps, false, &t("search_page"));
            if !app.store.searches.is_empty() && b.found.is_none() {
                p.open("", &t("recent_searches"), false);
                for q in &app.store.searches { p.button(Action::Recent(q.clone()), q, false); }
                p.close();
            }
            match &b.found {
                None => shelf_rows(p, &b.shelves),
                Some((_, Load::Loading)) => p.html += "<div class=wait></div>",
                Some((_, Load::Failed)) => p.failed(),
                Some((q, Load::Ready(a))) => {
                    let title = match &a.better { Some(b) => tv("corrected", &[("q", q), ("better", b)]), None => tv("results_for", &[("q", q)]) };
                    if let Some(better) = &a.maybe { p.open("", &t("did_you_mean"), false); p.button(Action::Recent(better.clone()), better, false); p.close(); }
                    let people = |p: &mut Page| if let Some((name, items)) = &a.person { p.posters(&tv("titles_with", &[("name", name)]), items, false); };
                    if a.person_first { people(p); }
                    if a.items.is_empty() && a.person.is_none() { p.note("note", &t("no_results")); }
                    for (i, seven) in a.items.chunks(7).enumerate() {
                        p.open("gridrow", if i == 0 { &title } else { "" }, true);
                        for x in seven { p.item(Action::Open(x.clone()), "card", &cover(&image(&x.poster, "w342"), &x.name)); }
                        p.close();
                    }
                    if !a.person_first { people(p); }
                }
            }
        }
        Tab::Account => {
            p.html += &format!("<h1>{}</h1>", esc(&app.store.user));
            p.open("", &t("language"), false);
            for (i, l) in LANGS.iter().enumerate() { p.item(Action::Lang(i), if i == lang() { "btn now" } else { "btn" }, l.1); }
            p.close();
            p.open("", "", false);
            p.button(Action::Logout, &t("logout"), false);
            p.close();
            // Logo e frase, in inglese, sono quelli chiesti dalle regole di TMDB.
            p.html += "<div class=credit><img src=\"https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg\" onerror=\"this.remove()\"><p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p></div>";
        }
    }
}

fn sized(url: &str) -> String {
    ["w780", "w500", "original"].iter().fold(url.to_string(), |u, s| u.replace(&format!("/t/p/{s}/"), "/t/p/w342/"))
}

fn continue_row(app: &App, p: &mut Page) {
    if app.store.saved.history.is_empty() { return; }
    p.open("saved", &t("continue"), false);
    for x in &app.store.saved.history {
        let (tv_, id) = (x["type"] == "tv", id_of(x));
        let (s, e) = app.store.target(tv_, id);
        let v = app.store.video(tv_, id, s, e);
        let at = if tv_ { tv("ep_short", &[("s", &s.to_string()), ("e", &e.to_string())]) } else if v.ratio > 0.0 { tv("stopped_at", &[("t", &clock(v.t))]) } else { String::new() };
        let more = if v.ratio > 0.0 { time_left(&v) } else if x["next"] == true { t("next_episode") } else { String::new() };
        p.item(Action::Open(saved_title(x)), "card", &format!("{}{}<small>{}</small><small>{}</small>", cover(&sized(str_of(x, &["poster"])), str_of(x, &["title"])), bar(v.ratio), esc(&at), esc(&more)));
    }
    p.close();
}

fn date(iso: &str) -> String {
    match (lang(), iso.split('-').collect::<Vec<_>>().as_slice()) {
        (1, _) => iso.into(),
        (_, [y, m, d]) => format!("{d}/{m}/{y}"),
        _ => iso.into(),
    }
}

fn detail(app: &App, d: &Detail, p: &mut Page) {
    let x = &d.title;
    let none = Value::Null;
    let info = if let Load::Ready(i) = &d.info { &**i } else { &none };
    let (s, e) = app.store.target(x.tv, x.id);
    let v = app.store.video(x.tv, x.id, s, e);
    let (ss, ee) = (s.to_string(), e.to_string());
    let ep = [("s", ss.as_str()), ("e", ee.as_str())];

    let backdrop = match str_of(info, &["backdrop_path"]) { "" => x.backdrop.as_str(), b => b };
    p.html += &format!("<div class=\"hero tall\" style=\"background-image:url('{}')\"><div>", esc(&image(backdrop, "w1280")));
    let logo = crate::tmdb::logo(info);
    if logo.is_empty() { p.html += &format!("<h1>{}</h1>", esc(&x.name)) } else { p.html += &format!("<img class=title src=\"{}\" alt=\"{}\">", esc(&logo), esc(&x.name)) }
    let vote = info["vote_average"].as_f64().unwrap_or(0.0);
    let genres = list(&info["genres"]).iter().take(3).map(|g| str_of(g, &["name"])).collect::<Vec<_>>().join(", ");
    let year: String = str_of(info, &["release_date", "first_air_date"]).chars().take(4).collect();
    let length = match (number(&info["runtime"]), number(&info["number_of_seasons"])) { (0, 0) => String::new(), (0, n) => tn("seasons", n), (n, _) => format!("{n} min") };
    p.html += "<p class=meta>";
    if vote > 0.0 { p.html += &format!("<b>★ {vote:.1}</b>"); }
    for m in [year, length, crate::tmdb::age_rating(info), genres] { if !m.is_empty() { p.html += &format!("<span>{}</span>", esc(&m)); } }
    p.html += "</p>";
    match &d.info {
        Load::Ready(_) => { let o = str_of(info, &["overview"]); p.html += &format!("<p>{}</p>", esc(if o.is_empty() { &x.overview } else { o })) }
        Load::Loading => p.html += &format!("<p>{}</p>", esc(&x.overview)),
        Load::Failed => p.html += &format!("<p>{}</p>", esc(&t("page_error"))),
    }
    p.open("top wrap", "", false);
    if matches!(d.info, Load::Failed) { p.button(Action::Retry, &t("retry"), true); }
    let label = match (v.resume_at > 0, x.tv) { (true, true) => tv("resume_ep", &ep), (true, false) => tv("resume_from", &[("t", &clock(v.resume_at as f64))]), (false, true) => tv("watch_ep", &ep), (false, false) => t("watch") };
    p.button(Action::Play { s, e, restart: false }, &label, true);
    if v.resume_at > 0 { p.button(Action::Play { s, e, restart: true }, &t("restart"), false); }
    p.button(Action::PickList, &t("add_to_list"), false);
    let seen = t(if v.seen { "mark_unseen" } else { "mark_seen" });
    p.button(Action::Seen(s, e, !v.seen), &if x.tv { format!("{seen}: {}", tv("ep_short", &ep)) } else { seen }, false);
    if app.store.in_history(x.tv, x.id).is_some() { p.button(Action::DropContinue, &t("remove_continue"), false); }
    let source = if app.source == 0 { "VixSrc".into() } else { (app.source + 1).to_string() };
    p.button(Action::Source, &tv("video_source", &[("n", &source)]), false);
    p.close();
    p.html += "</div></div>";

    let seasons = crate::tmdb::seasons(info);
    if seasons.len() > 1 {
        p.open("seasons", "", false);
        for n in &seasons { p.item(Action::Season(*n), if *n == d.season { "btn now" } else { "btn" }, &esc(&tv("season_n", &[("n", &n.to_string())]))); }
        p.close();
    }
    if !d.episodes.is_empty() {
        p.open("eps", &t("episodes"), false);
        for ep in &d.episodes {
            let n = number(&ep["episode_number"]);
            let v = app.store.video(true, x.id, d.season, n);
            let out = is_out(ep);
            let name = match str_of(ep, &["name"]) { "" => tv("episode_n", &[("n", &n.to_string())]), n => n.into() };
            let note = if !out { tv("airs_on", &[("d", &date(str_of(ep, &["air_date"])))]) } else if v.ratio > 0.0 { time_left(&v) } else if v.seen { format!("✓ {}", t("watched")) } else if number(&ep["runtime"]) > 0 { format!("{} min", number(&ep["runtime"])) } else { String::new() };
            let still = image(str_of(ep, &["still_path"]), "w300");
            let pic = if still.is_empty() { "<span class=still></span>".into() } else { format!("<span class=still><img data-src=\"{}\"></span>", esc(&still)) };
            let class = format!("ep{}{}", if !out { " later" } else { "" }, if (d.season, n) == (s, e) { " now" } else { "" });
            p.item(if out { Action::Play { s: d.season, e: n, restart: false } } else { Action::None }, &class, &format!("{pic}{}<strong>{n}. {}</strong><small>{}</small>", bar(v.ratio), esc(&name), esc(&note)));
        }
        p.close();
    }
    p.posters(&t(if x.tv { "similar_shows" } else { "similar_movies" }), &d.similar, false);
}
