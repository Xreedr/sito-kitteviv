// Player: riparte dal punto salvato e salva dove sei mentre guardi.
import { requireSession } from './session.js';
import { t, tn, getLang } from './i18n.js';
import { titleDetails, seasonEpisodes, nextEpisode, similarTitles, image } from './tmdb.js';
import {
  getVideo, saveVideo, setSeen, isFinished, playTarget, findInHistory, putInHistory, dropFromHistory, watchUrl, sync, syncSoon,
} from './store.js';
import { h, icon, brand, tail, setTail, clock, timeLeft, button, chapterName, chapterCuts, chapterButtons, markChapter, message, episodeRow, posterCard, rail, removeIn, toast, busy } from './ui.js';
import { isTV, keyName } from './remote.js';
import { playerBar } from './player-bar.js';
import { castButton, listenForCast } from './cast.js';
import { takeBack } from './tv-control.js';
import { chapters, chapterAt, loadChapters } from './chapters.js';
import { isCode, newRoom, oldRoom } from './together.js';
import { avatarSrc } from './avatar.js';

requireSession();

const PLAYER = 'https://vixsrc.to';
const PLAYER_ORIGIN = new URL(PLAYER).origin;

// Solo la prima fonte accetta un punto di partenza. La terza dice a che minuto è, ma non prende comandi (anyembed.xyz/embed-guide).
const SOURCES = [
  (type, id, s, e, startAt) => {
    const url = new URL(PLAYER + (type === 'movie' ? `/movie/${id}` : `/tv/${id}/${s}/${e}`));
    url.search = new URLSearchParams({ lang: audio, autoplay: 'true', primaryColor: '8e7cff', secondaryColor: '191b2e', ...(startAt && { startAt }) });
    return url.href;
  },
  (type, id, s, e) => `https://vidsrc.to/embed/${type === 'movie' ? `movie/${id}` : `tv/${id}/${s}/${e}`}`,
  (type, id, s, e) => `https://embed.smashystream.com/playere.php?tmdb=${id}${type === 'movie' ? '' : `&season=${s}&episode=${e}`}`,
];

const el = id => document.getElementById(id);
const screen = el('screen'), progress = el('progress'), info = el('info'), side = el('side');

const params = new URLSearchParams(location.search);
const type = params.get('type') === 'tv' ? 'tv' : 'movie';
const id = params.get('id') || '';
if (!/^\d+$/.test(id)) location.replace('home.html');
if (params.get('t')) history.replaceState(null, '', location.pathname + location.search.replace(/&t=0\b/, ''));

let from = params.get('t') === '0' ? 0 : undefined; // "Ricomincia da capo" dalla scheda del titolo: vale una volta sola
let s, e;                 // episodio in corso
let source = SOURCES[params.get('source')] ? Number(params.get('source')) : 0; // la sceglie anche chi manda il video dal telefono
let audio = 'it';         // lingua chiesta a VixSrc
let details = null;       // scheda TMDB del titolo
let episode = null;       // scheda TMDB dell'episodio
let next;                 // episodio seguente: null se non c'è o non è uscito, undefined se non si sa ancora
let shownSeason = 1;
let frame = null, oldWindow = null;
let play = null;          // stato della riproduzione in corso
let marks = null;         // tempi di sigla e titoli di coda, appena arrivano

const holder = h('div'); // qui dentro il player si cambia senza toccare i comandi della TV
screen.append(holder);

function readAddress() {
  if (type !== 'tv') return;
  const q = new URLSearchParams(location.search);
  const saved = playTarget('tv', id);
  s = parseInt(q.get('s')) || saved.s;
  e = parseInt(q.get('e')) || (q.get('s') ? 1 : saved.e);
}

// ── Riproduzione ──

function startPlayer(from) {
  const saved = getVideo(type, id, s, e);
  const startAt = Math.floor(from === undefined ? saved.resumeAt : from);
  play = {
    t: startAt, d: saved.d, startAt,
    armed: !startAt,      // finché il player non arriva al punto salvato, i suoi tempi non si salvano
    firstEvent: 0, savedAt: 0, finished: false, paused: false,
    began: Date.now(), live: false, took: null, // quando il video scorre davvero, e dopo quanti secondi
  };
  oldWindow = frame && frame.contentWindow;
  stopCountdown();
  wake(false);
  const loading = h('.loading', {}, tail(0.12), h('p', {}, t('player_loading')));
  frame = h('iframe', { title: titleName() || 'Video', allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', allowfullscreen: true, src: SOURCES[source](type, id, s, e, startAt) });
  const ready = () => loading.remove();
  frame.addEventListener('load', ready);
  setTimeout(ready, 8000);
  holder.replaceChildren(frame, loading);
  drawProgress();
}

const THIRD = 2, THIRD_ORIGIN = 'https://anyembed.xyz';
addEventListener('message', ev => {
  if (source !== THIRD || ev.origin !== THIRD_ORIGIN || !ev.source || ev.source === oldWindow || !ev.data || ev.data.type !== 'PLAYER_EVENT') return;
  const { currentTime, duration, paused } = ev.data.data || {};
  if (!(duration > 0)) return;
  // Il minuto serve al telefono. Non si salva: qui si riparte sempre dall'inizio e coprirebbe quello di VixSrc.
  play.heard = { t: currentTime || 0, d: duration };
  play.paused = Boolean(paused);
  if (play.paused || !currentTime) wake(false);
  else if (!calmTimer && !screen.classList.contains('calm')) calmTimer = setTimeout(calm, 5000);
});

// Sulla TV la terza fonte tiene i suoi pulsanti sopra il video finché non si muove un puntatore, e spesso non c'è.
// Il riquadro diventa più alto dello schermo: il video resta al centro e i pulsanti finiscono fuori.
// Un velo trasparente si accorge del puntatore e li fa tornare.
let calmTimer = null;
const veil = h('.veil', { onmousemove: () => wake(true), onclick: () => wake(true) });
function calm() {
  calmTimer = null;
  if (!bar || !bar.isOpen() || source !== THIRD || play.paused) return;
  screen.classList.add('calm');
  screen.append(veil);
  screen.focus(); // i tasti tornano a noi, Indietro compreso
}
function wake(again) {
  clearTimeout(calmTimer);
  calmTimer = again ? setTimeout(calm, 8000) : null;
  screen.classList.remove('calm');
  veil.remove();
}

addEventListener('message', ev => {
  if (source !== 0 || ev.origin !== PLAYER_ORIGIN || !ev.source || ev.source === oldWindow) return;
  let msg = ev.data;
  if (typeof msg === 'string') { try { msg = JSON.parse(msg); } catch { return; } }
  if (!msg || msg.type !== 'PLAYER_EVENT') return;
  // La documentazione dice "data", ma il player manda i valori dentro "event".
  const { event, currentTime, duration } = msg.data || msg.event || {};
  if (currentTime == null) {
    // Alcuni eventi arrivano senza minuto: per la pausa e la fine basta l'ultimo conosciuto.
    if (event === 'ended' || (event === 'pause' && play.armed)) onPlayer(event, play.t, play.d);
    return;
  }
  onPlayer(event, Number(currentTime) || 0, Number(duration) || 0);
});

function onPlayer(event, time, duration) {
  const was = play.paused;
  if (event === 'pause' || event === 'ended') play.paused = true;
  else if (event === 'play' || event === 'timeupdate') play.paused = false;
  const d = duration || play.d || ((episode || {}).runtime || (details || {}).runtime || 0) * 60;
  if (!d) return;
  if (room && play.live && event !== 'ended') {
    // Non tutti i salti arrivano come "seeked": si riconoscono anche dal minuto.
    if (event === 'seeked' || Math.abs(time - play.t) > 4) room.changed('minute'); else if (was !== play.paused) room.changed('state');
  }
  if (event === 'ended') { play.armed = true; update(d, d); store(); finish(); syncSoon(300); startCountdown(); return; }

  if (!play.armed) {
    if (!play.firstEvent) play.firstEvent = Date.now();
    // Arrivato al punto salvato, oppure chi guarda ha scelto davvero un altro minuto.
    if (time >= play.startAt - 10 || Date.now() - play.firstEvent > 15000) play.armed = true;
    else return;
  }
  if (time < 1) return;
  if (!play.live && event === 'timeupdate') { play.live = true; play.took = (Date.now() - play.began) / 1000; }
  update(time, d);
  const now = Date.now();
  const important = event === 'pause' || event === 'seeked';
  if (important || now - play.savedAt > 5000) { store(); play.savedAt = now; syncSoon(important ? 800 : 30000); }

  if (isFinished(time, d)) finish();
  else if (play.finished) { play.finished = false; remember(); } // tornato indietro dopo i titoli di coda
}

function update(time, d) {
  play.t = time;
  play.d = d;
  drawProgress();
}

function store() {
  if (source === 0 && play && play.armed && play.t >= 1 && play.d) saveVideo(type, id, s, e, play.t, play.d);
}

// Mette questo titolo in cima a "Continua a guardare".
function remember(at = {}) {
  if (!details) return;
  putInHistory({
    id, type, title: titleName(), backdrop: image(details.backdrop_path, 'w780'), poster: image(details.poster_path, 'w342'),
    ...(type === 'tv' && { season: s, episode: e, epname: (episode || {}).name || '' }), ...at,
  });
}

// Visto fino ai titoli di coda: si passa all'episodio dopo, o si toglie il titolo se è finito.
function finish() {
  if (play.finished) return;
  play.finished = true;
  if (next) remember({ season: next.s, episode: next.e, epname: next.name, next: true });
  else if (type === 'movie' || next === null) dropFromHistory(type, id);
  if (type === 'tv') drawEpisodes();
}

let countdown = null;
function stopCountdown() { clearInterval(countdown); removeIn(screen, '.up-next'); if (bar) bar.draw(); }
// Dopo l'ultimo episodio uscito non parte niente: si dice, e si può tornare al catalogo.
function showEnd() {
  stopCountdown();
  screen.append(h('.up-next', { role: 'dialog', 'aria-label': t('series_end') },
    h('img', { src: 'img/serie-finita.svg', alt: '', width: 240, height: 180 }),
    h('h2', {}, t('series_end')), h('p', {}, t('series_end_text')),
    h('.actions', {}, button(t('go_home'), { look: 'main', href: 'home.html' }), button(t('stay'), { onclick: stopCountdown }))));
  if (bar) { bar.draw(); screen.querySelector('.up-next .btn-main').focus(); }
}
function startCountdown() {
  if (type === 'tv' && next === null) { showEnd(); return; }
  if (!next) return;
  stopCountdown();
  let left = 8;
  const label = h('p', {}, t('next_in', { n: left }));
  const go = () => goTo(next.s, next.e);
  screen.append(h('.up-next', { role: 'dialog', 'aria-label': t('next_episode') },
    h('h2', {}, next.name || t('ep_long', next)), label,
    h('.actions', {}, button(t('play_now'), { look: 'main', iconName: 'play', onclick: go }), button(t('stay'), { onclick: stopCountdown }))));
  if (bar) { bar.draw(); screen.querySelector('.up-next .btn-main').focus(); }
  countdown = setInterval(() => { left--; if (left) label.textContent = t('next_in', { n: left }); else go(); }, 1000);
}

// ── Telecomando ──

// In pausa il player si chiude: è l'unico modo di fermarlo da qui. Riprendendo riparte dallo stesso minuto.
function pausePlayer() {
  store();
  syncSoon(800);
  play.paused = true;
  oldWindow = frame && frame.contentWindow;
  const picture = image((details || {}).backdrop_path, 'w1280');
  holder.replaceChildren(h('.paused', {}, picture && h('img', { src: picture, alt: '' }), h('p', {}, t('paused')),
    room && button(t('resume'), { look: 'main', iconName: 'play', onclick: () => player.toggle() })));
  drawProgress();
}

const player = {
  chapters: () => parts(),
  chapter: x => chapterName(x, type),
  state: () => ({ t: 0, d: 0, ...play, ...(source && ((play || {}).heard || { t: 0, d: 0 })), ours: source === 0, next: Boolean(next), audio, name: [titleName(), type === 'tv' && t('ep_short', { s, e })].filter(Boolean).join(', ') }),
  toggle: () => { if (play.paused) startPlayer(play.d && play.t >= play.d ? 0 : play.t); else pausePlayer(); moved(); },
  seek: at => {
    if (play.paused) { play.t = at; play.armed = true; store(); drawProgress(); }
    else startPlayer(at);
    moved();
  },
  next: () => goTo(next.s, next.e),
  audio: () => { audio = audio === 'it' ? 'en' : 'it'; if (!play.paused) startPlayer(play.t); },
  stay: stopCountdown,
  give: () => { wake(true); frame.focus(); },
};
const bar = isTV() ? playerBar(screen, player) : null;
if (bar) {
  screen.tabIndex = 0;
  screen.setAttribute('role', 'button');
  screen.setAttribute('aria-label', t('open_player'));
  screen.addEventListener('keydown', ev => {
    if (keyName(ev) !== 'Enter' || ev.target !== screen || bar.isOpen()) return;
    ev.preventDefault();
    bar.enter();
  });
}

// ── Guarda sulla TV ──

// Partito sulla TV: qui il video si ferma, e il suo minuto non deve più coprire quello della TV.
function movedToTV() {
  leaveRoom();
  stopCountdown();
  play.armed = false;
  oldWindow = frame && frame.contentWindow;
  holder.replaceChildren(h('.on-tv', {}, h('p', {}, t('on_tv')),
    button(t('resume_here'), { look: 'main', iconName: 'play', onclick: resumeHere })));
}

function resumeHere() {
  const was = takeBack();
  sync().then(() => {
    if (was && was.type === type && Number(was.id) === Number(id)) {
      if (was.d) from = was.t; // senza minuto si riprende da quello salvato
      if (type === 'tv' && (was.s !== s || was.e !== e)) history.replaceState(null, '', watchUrl(type, id, was.s, was.e));
    }
    openEpisode();
  });
}

// I comandi che arrivano dal telefono.
function fromPhone(order) {
  if (!play) return;
  if (order.do === 'next' && next) goTo(next.s, next.e);
  else if (order.do === 'stop') {
    if (!play.paused) pausePlayer(); // il video si ferma subito, poi si salva e si esce
    const leave = () => { location.href = 'home.html'; };
    Promise.race([sync(), new Promise(done => setTimeout(done, 1500))]).then(leave, leave);
  }
  else if (source !== 0) return;
  else if (order.do === 'seek') { stopCountdown(); player.seek(Number(order.t) || 0); }
  else if (order.do === (play.paused ? 'play' : 'pause')) {
    // Il minuto del telefono conta solo se si è anche spostato: di qualche secondo sbaglia sempre.
    const moved = Math.abs(order.t - play.t) > 8;
    stopCountdown();
    if (moved && play.paused) play.t = order.t;
    player.toggle();
    if (moved && play.paused) player.seek(order.t);
  }
}

// ── Guarda insieme ──

let room = null;
let together = null; // riquadro sotto la riga dei progressi
const moved = () => { if (room) room.changed('minute'); };
const address = (season, number) => watchUrl(type, id, season, number) + (room ? `&room=${room.code}` : '');

const inRoom = {
  state: () => play && { type, id, s: s || 0, e: e || 0, t: play.t, d: play.d, paused: play.paused, live: play.live, took: play.took },
  follow: to => {
    stopCountdown();
    if (type === 'tv' && (to.s !== s || to.e !== e)) {
      store();
      history.replaceState(null, '', address(to.s, to.e));
      from = to.t;
      openEpisode();
    } else if (!to.paused) { store(); startPlayer(to.t); }
    if (to.paused) stopAt(to.t);
  },
};
function stopAt(at) {
  play.t = at;
  play.armed = true;
  pausePlayer();
}

const tellRoom = {
  people: list => {
    const names = list.map(x => `${x.key} ${x.avatar}`).join();
    if (!together || together.names === names) return;
    together.names = names;
    together.people.replaceChildren(...list.map(x => h('li', {},
      x.avatar ? h('img.avatar', { src: avatarSrc(x.avatar), alt: '', width: 36, height: 36 }) : h('span.avatar', {}, icon('user')), h('span', {}, x.name))));
  },
  did: (what, who) => toast(what === 'error' ? t('together_error') : t(`together_${what}`, { name: who })),
  behind: seconds => {
    if (!together) return;
    together.late.hidden = !seconds;
    if (seconds) together.late.firstChild.textContent = t(seconds > 0 ? 'together_behind' : 'together_ahead', { n: Math.abs(seconds) });
  },
};

async function shareRoom() {
  const url = new URL(address(s, e), location.href).href;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { navigator.share({ title: document.title, url }).catch(() => {}); return; }
  try { await navigator.clipboard.writeText(url); toast(t('together_copied')); }
  catch (error) { prompt(t('together_copy'), url); }
}

function drawRoom() {
  if (together) { together.box.remove(); together = null; }
  if (!room) return;
  const people = h('ul.together-people');
  const late = h('p.together-late', { hidden: true }, h('span'), button(t('together_align'), { onclick: () => room.align() }));
  const box = h('section.together', { 'aria-label': t('together') },
    h('h2', {}, t('together')), people, h('p.note', {}, t('together_note')), late,
    h('.actions', {}, button(t('together_copy'), { look: 'main', onclick: shareRoom }),
      button(t('together_leave'), { iconName: 'close', onclick: leaveRoom })));
  together = { box, people, late, names: '' };
  progress.after(box);
}

async function openRoom(ev) {
  busy(ev.currentTarget, t('together'));
  if (source) { source = 0; line = null; startPlayer(); } // le altre fonti non prendono comandi
  const fresh = newRoom(inRoom, tellRoom);
  try {
    await fresh.create();
    room = fresh;
    history.replaceState(null, '', address(s, e));
    drawRoom();
  } catch (error) { fresh.leave(); toast(t('together_error')); }
  drawInfo();
}

function leaveRoom() {
  if (!room) return;
  room.leave();
  room = null;
  history.replaceState(null, '', address(s, e));
  drawRoom();
  drawInfo();
}

// Arrivati dal link: si parte da dove sono gli altri.
async function enterRoom(code) {
  const old = oldRoom(code, inRoom, tellRoom);
  let to = null;
  try {
    to = await old.join(type, id);
    if (!to) toast(t('together_gone'));
  } catch (error) { toast(t('together_error')); }
  if (!to) { history.replaceState(null, '', location.pathname + location.search.replace(/&room=[^&]*/, '')); openEpisode(); return; }
  room = old;
  history.replaceState(null, '', address(to.s, to.e));
  from = to.t;
  openEpisode();
  if (to.paused) stopAt(to.t);
  drawRoom();
  room.start();
}

// ── Riga dei progressi ──

// Solo con VixSrc: con le altre fonti non ci si può spostare. Si ricalcolano se cambiano i dati o la durata.
let cut = { list: [] };
function parts() {
  const d = play && source === 0 ? Math.round(play.d) : 0;
  if (cut.marks !== marks || cut.d !== d) cut = { marks, d, list: chapters(marks, d) };
  return cut.list;
}

let line = null;
function drawProgress() {
  if (bar) bar.draw();
  const ratio = play.d ? Math.min(1, play.t / play.d) : 0;
  if (!ratio) { line = null; progress.replaceChildren(h('p.note', {}, t(source ? 'source_no_time' : 'saving'))); return; }
  if (!line) {
    line = { tail: tail(ratio, { size: 'medium' }), at: h('span'), left: h('span'), note: h('p.note') };
    progress.replaceChildren(line.tail, h('.times', {}, line.at, line.left), line.note);
  }
  setTail(line.tail, ratio);
  const list = parts();
  if (line.list !== list) {
    if (line.row) line.row.remove();
    line.tail.querySelectorAll('.cut').forEach(x => x.remove());
    line.list = list;
    line.row = list.length ? chapterButtons(list, type, at => { store(); startPlayer(at); moved(); }) : null;
    if (line.row) { line.tail.lastChild.before(...chapterCuts(list)); line.note.before(line.row); }
  }
  if (line.row) markChapter(line.row, list, chapterAt(list, play.t));
  line.at.textContent = `${clock(play.t)} / ${clock(play.d)}`;
  line.left.textContent = isFinished(play.t, play.d) ? '' : timeLeft(play);
  line.note.textContent = source ? t('source_no_time') : play.armed ? t('saving') : t('resumed_from', { t: clock(play.startAt) });
}

// ── Titolo, azioni, fonti ──

const titleName = () => {
  const d = details || {};
  return d.title || d.name || (findInHistory(type, id) || {}).title || '';
};

function drawInfo() {
  const name = titleName();
  const video = getVideo(type, id, s, e);
  const d = details || {};
  document.title = [name, type === 'tv' && t('ep_short', { s, e })].filter(Boolean).join(', ') + ' – Kitteviv';
  const epName = episode && episode.name ? `: ${episode.name}` : '';
  info.replaceChildren(...[
    h('h1', {}, name),
    type === 'tv' && h('p.info-ep', {}, t('ep_long', { s, e }) + epName),
    h('.actions', {},
      next && button(t('next_episode'), { look: 'main', iconName: 'next', href: watchUrl(type, id, next.s, next.e), onclick: ev => inPlace(ev, next.s, next.e) }),
      castButton(() => { store(); return { type, id, s, e, source, d: play.d, name: player.state().name }; }, taken => { if (taken) movedToTV(); drawInfo(); }),
      button(t('restart'), { iconName: 'restart', onclick: () => { store(); remember(); startPlayer(0); moved(); } }),
      !room && !isTV() && button(t('together'), { iconName: 'user', onclick: openRoom }),
      button(t(video.seen ? 'mark_unseen' : 'mark_seen'), { iconName: video.seen ? 'close' : 'check', onclick: () => { setSeen(type, id, s, e, !video.seen); drawInfo(); drawEpisodes(); } }),
      button(t('details'), { iconName: 'down', href: `home.html#titolo/${type}/${id}` })),
    h('.sources', {}, h('span', { id: 'source-label' }, t('source')),
      h('div', { role: 'group', 'aria-labelledby': 'source-label', 'aria-describedby': 'source-note' }, SOURCES.map((_, i) => h('button', {
        type: 'button', 'aria-pressed': String(i === source), disabled: Boolean(room && i),
        onclick: () => { if (i === source) return; store(); source = i; line = null; drawInfo(); startPlayer(); if (bar) { bar.reset(); bar.enter(); } },
      }, i ? t('source_n', { n: i + 1 }) : 'VixSrc'))),
      h('p.note', { id: 'source-note' }, t('sources_note'))),
    h('.meta', {},
      d.vote_average ? h('span.meta-rating', {}, `★ ${d.vote_average.toFixed(1)}`) : null,
      h('span', {}, (d.release_date || d.first_air_date || '').slice(0, 4)),
      d.runtime ? h('span', {}, `${d.runtime} min`) : null,
      d.number_of_seasons ? h('span', {}, tn('seasons', d.number_of_seasons)) : null,
      h('span', {}, (d.genres || []).slice(0, 3).map(g => g.name).join(', '))),
    details && h('p.info-text', {}, (episode || {}).overview || d.overview || t('no_overview')),
  ].filter(Boolean));
}

// ── Episodi ──

const seasons = () => ((details || {}).seasons || []).filter(x => x.season_number > 0 && x.episode_count > 0);

async function drawEpisodes(scroll) {
  if (type !== 'tv' || !seasons().length) return;
  let list = side.querySelector('.ep-list');
  if (!list) {
    list = h('ul.ep-list');
    const select = h('select.select', { 'aria-label': t('episodes'), onchange: ev => { shownSeason = Number(ev.target.value); drawEpisodes(true); } },
      seasons().map(x => h('option', { value: x.season_number }, t('season_n', { n: x.season_number }))));
    side.append(h('.side-head', {}, h('h2', {}, t('episodes')), select), list);
    side.hidden = false;
    el('room').classList.add('with-side');
  }
  const wanted = shownSeason;
  side.querySelector('select').value = wanted;
  try {
    const episodes = await seasonEpisodes(id, wanted);
    if (wanted !== shownSeason) return;
    const at = list.scrollTop;
    list.replaceChildren(...episodes.map(ep => {
      const n = ep.episode_number, video = getVideo('tv', id, wanted, n);
      return episodeRow(ep, {
        video, current: wanted === s && n === e, href: watchUrl('tv', id, wanted, n),
        onclick: ev => inPlace(ev, wanted, n),
        onSeen: () => { setSeen('tv', id, wanted, n, !video.seen); drawEpisodes(); if (wanted === s && n === e) drawInfo(); },
      });
    }));
    const current = list.querySelector('.ep-current');
    list.scrollTop = scroll ? (current ? current.offsetTop - list.offsetTop - 60 : 0) : at;
  } catch { list.replaceChildren(h('li', {}, message(t('row_error'), () => drawEpisodes(scroll), 'errore'))); }
}

// ── Titoli simili ──

// Una volta sola: cambiando episodio restano gli stessi. Se non arrivano, la riga non compare.
async function drawSimilar() {
  const box = el('similar');
  if (box.childElementCount) return;
  const items = await similarTitles(type, id).catch(() => []);
  if (!items.length || box.childElementCount) return;
  box.append(h('h2', {}, t(type === 'tv' ? 'similar_shows' : 'similar_movies')),
    rail(items.map(x => posterCard(x, `home.html#titolo/${x.type}/${x.id}`))));
  box.hidden = false;
}

function inPlace(ev, season, number) {
  if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return; // nuova scheda del browser
  ev.preventDefault();
  if (season === s && number === e) return;
  goTo(season, number);
}

function goTo(season, number) {
  store();
  history.pushState(null, '', address(season, number));
  openEpisode();
  moved();
  scrollTo({ top: 0, behavior: 'smooth' });
}

// Carica l'episodio (o il film) scritto nell'indirizzo.
async function openEpisode() {
  readAddress();
  if (bar) bar.reset();
  shownSeason = s;
  episode = null; next = undefined; line = null; marks = null;
  startPlayer(from);
  from = undefined;
  drawInfo();
  if (bar) bar.enter();
  const wanted = `${s}/${e}`;
  loadChapters(type, id, s, e).then(found => { if (wanted === `${s}/${e}`) { marks = found; drawProgress(); } });
  await loadInfo();
}

async function loadInfo() {
  const wanted = `${s}/${e}`;
  try {
    details = await titleDetails(type, id);
    if (type === 'tv') {
      const [episodes, following] = await Promise.all([
        seasonEpisodes(id, s).catch(() => []), nextEpisode(id, seasons(), s, e).catch(() => undefined)]);
      if (wanted !== `${s}/${e}`) return;
      episode = episodes.find(x => x.episode_number === e) || null;
      next = following;
    }
    frame.title = titleName();
    if (play.finished) { play.finished = false; finish(); } // finito prima di sapere cosa viene dopo
    else remember();
    syncSoon();
    drawInfo();
    drawEpisodes(true);
    drawSimilar();
  } catch {
    if (wanted === `${s}/${e}`) info.append(message(t('page_error'), loadInfo, 'senza-connessione'));
  }
}

// ── Avvio ──

el('top').append(h('a.back', { href: 'home.html' }, icon('left'), t('back')), brand('home.html'));
document.documentElement.lang = getLang().slice(0, 2);
addEventListener('popstate', () => { store(); openEpisode(); moved(); });
addEventListener('pagehide', store);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { store(); sync(); } });

const roomCode = params.get('room');
const begin = () => (isCode(roomCode) && !isTV() ? enterRoom(roomCode) : openEpisode());

// Si aspetta un attimo il cloud: il punto più recente può venire da un altro dispositivo.
Promise.race([sync(), new Promise(done => setTimeout(done, 1500))]).then(begin, begin);
listenForCast({ state: () => { if (!play) return null; const { t: at, d, paused, ours, next: more, name } = player.state(); return { type, id: Number(id), s: s || 0, e: e || 0, name, t: at, d, paused, ours, next: more }; }, order: fromPhone });
