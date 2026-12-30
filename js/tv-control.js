// Il telefono come telecomando: quando una TV sta riproducendo, in basso compare la barra con i comandi.
// Lo stato e i comandi passano dal cloud, vedi js/cast.js.
import { h, icon, iconButton, clock, chapterButtons, markChapter, topLayer, toast } from './ui.js';
import { chapters, chapterAt, loadChapters } from './chapters.js';
import { t } from './i18n.js';
import { isTV } from './remote.js';
import { currentUser } from './session.js';
import { load } from './cloud.js';
import { readField, sendOrder, isPlaying, minuteOf, CASTED } from './cast.js';

const EVERY = 2500, STEP = 10;
const ANSWER_IN = 9000; // finché la TV non conferma si mostra quello che si è chiesto

let tv = null;          // ultimo stato arrivato
let seenAt = 0;         // quando è arrivato
let fresh = false;      // l'abbiamo visto cambiare: l'orologio della TV non conta più
let asked = null;       // ultimo comando: { at, until }
let lastAt = 0;         // l'ultimo stato letto dal cloud, anche se non mostrato
let wide = false, dragging = false, seekTimer, pollTimer, drawTimer, bar, parts;

let cut = { list: [] }; // capitoli del titolo che sta sulla TV

const minute = () => minuteOf(tv, seenAt, fresh, Date.now());

function build() {
  const round = (label, look, onclick) => h('button.round', { type: 'button', 'aria-label': label, title: label, onclick }, look);
  parts = {
    name: h('strong'), sub: h('span', {}, t('on_tv')), at: h('span'), total: h('span'),
    small: round('', icon('pause'), toggle),
    big: round('', icon('pause'), toggle),
    slider: h('input', { type: 'range', min: 0, step: 1, 'aria-label': t('tv_minute'),
      oninput: () => { dragging = true; parts.at.textContent = clock(parts.slider.value); },
      onchange: () => { dragging = false; seek(Number(parts.slider.value)); } }),
    next: iconButton(t('next_episode'), 'next', () => { order({ do: 'next' }); toast(t('next_episode')); }),
    open: iconButton(t('tv_controls'), 'down', () => { wide = !wide; draw(); }),
  };
  parts.time = h('.tv-time', {}, parts.at, parts.slider, parts.total);
  parts.jumps = [round(t('back_10'), '−10', () => seek(minute() - STEP)), round(t('forward_10'), '+10', () => seek(minute() + STEP))];
  parts.more = h('.tv-more', { id: 'tv-more' }, parts.time,
    h('.tv-buttons', {}, iconButton(t('tv_stop'), 'stop', stop), parts.jumps[0], parts.big, parts.jumps[1], parts.next));
  parts.open.setAttribute('aria-controls', 'tv-more');
  bar = h('section.tv-control', { 'aria-label': t('tv_controls') },
    h('.tv-line', {}, icon('cast'), h('.tv-name', {}, parts.name, parts.sub), parts.small, parts.open), parts.more);
}

function setIcon(btn, paused) {
  const label = t(paused ? 'bar_play' : 'bar_pause');
  if (btn.title === label) return; // non si ridisegna sotto il dito
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.replaceChildren(icon(paused ? 'play' : 'pause'));
}

function drawChapters() {
  const { type, id, s, e } = tv, d = tv.ours ? Math.round(tv.d) : 0, key = [type, id, s, e, d].join('/');
  if (cut.key !== key) {
    if (cut.row) cut.row.remove();
    cut = { key, list: [] };
    if (d) loadChapters(type, id, s, e).then(found => {
      if (cut.key !== key) return;
      cut.list = chapters(found, d);
      if (!cut.list.length) return;
      cut.row = chapterButtons(cut.list, type, seek);
      parts.time.after(cut.row);
      if (tv) drawChapters();
    });
  }
  if (cut.row) markChapter(cut.row, cut.list, chapterAt(cut.list, minute()));
}

function draw() {
  const on = isPlaying(tv, seenAt, fresh, Date.now());
  document.body.classList.toggle('with-tv', on);
  if (!on) {
    clearInterval(drawTimer); drawTimer = null;
    if (bar) bar.remove();
    return;
  }
  if (!bar) build();
  // Con la scheda di un titolo aperta il resto della pagina è bloccato: la barra va messa lì dentro.
  if (bar.parentNode !== topLayer()) topLayer().append(bar);
  if (!drawTimer) drawTimer = setInterval(draw, 1000);
  bar.classList.toggle('tv-wide', wide);
  parts.more.hidden = !wide;
  parts.small.hidden = wide || !tv.ours;
  parts.big.hidden = !tv.ours;
  parts.time.hidden = !tv.ours && !tv.d; // con certe fonti il minuto si vede ma non si cambia
  parts.slider.disabled = !tv.ours;
  parts.jumps.forEach(x => { x.hidden = !tv.ours; });
  parts.next.hidden = !tv.next;
  parts.open.setAttribute('aria-expanded', String(wide));
  parts.name.textContent = tv.name || '';
  setIcon(parts.small, tv.paused);
  setIcon(parts.big, tv.paused);
  parts.total.textContent = clock(tv.d);
  parts.slider.max = Math.floor(tv.d) || 1;
  if (!dragging) {
    parts.slider.value = Math.floor(minute());
    parts.at.textContent = clock(minute());
  }
  parts.slider.setAttribute('aria-valuetext', clock(parts.slider.value));
  drawChapters();
}

// ── Comandi ──

function order(what) {
  asked = { at: Date.now(), until: Date.now() + ANSWER_IN };
  return sendOrder({ ...what, at: asked.at, to: tv.by }).catch(() => { asked = null; toast(t('cast_error')); });
}
// Lo stato cambia subito sullo schermo, la TV lo segue.
function pretend(change) {
  tv = { ...tv, t: minute(), ...change };
  seenAt = Date.now(); fresh = true;
  draw();
}
function toggle() {
  const paused = !tv.paused;
  clearTimeout(seekTimer);
  pretend({ paused });
  order({ do: paused ? 'pause' : 'play', t: Math.floor(tv.t) });
}
function seek(to) {
  pretend({ t: Math.max(0, Math.min(tv.d - 5, to)) });
  asked = { at: 0, until: Date.now() + ANSWER_IN };
  clearTimeout(seekTimer);
  const at = Math.floor(tv.t);
  seekTimer = setTimeout(() => { if (tv) order({ do: 'seek', t: at }); }, 700); // più tocchi diventano un salto solo
}
function stop() {
  order({ do: 'stop' });
  tv = null;
  draw();
}
// "Riprendi qui": ferma la TV e dice cosa stava facendo vedere.
export function takeBack() {
  if (!tv) return null;
  const was = { ...tv, t: Math.floor(minute()) };
  stop();
  return was;
}

// ── Stato ──

async function look() {
  clearTimeout(pollTimer);
  if (document.visibilityState !== 'visible') return;
  try {
    const now = readField(await load('playlists', currentUser()), 'tv');
    const answered = asked && now && (asked.at ? now.got === asked.at : now.id === asked.id && now.at !== asked.old);
    const waiting = asked && Date.now() < asked.until && !answered;
    if (now) lastAt = now.at;
    if (!waiting) {
      asked = null;
      if (!now) tv = null;
      else if (!tv || now.at !== tv.at || now.by !== tv.by) {
        fresh = Boolean(tv) || fresh;
        tv = now; seenAt = Date.now();
      }
    }
    draw();
  } catch (error) { /* senza rete si riprova al prossimo giro */ }
  // Con la TV ferma non si continua a chiedere: si riguarda quando si torna sulla pagina o si manda qualcosa.
  if (tv && isPlaying(tv, seenAt, fresh, Date.now())) pollTimer = setTimeout(look, EVERY);
  else { tv = null; fresh = false; }
}

if (!isTV()) {
  look();
  document.addEventListener('visibilitychange', look);
  addEventListener('pageshow', e => { if (e.persisted) look(); });
  addEventListener(CASTED, e => {
    // La TV l'ha appena preso: i comandi ci sono già mentre il video si carica.
    wide = true;
    tv = e.detail; seenAt = Date.now(); fresh = true;
    asked = { id: Number(tv.id), old: lastAt, until: Date.now() + 15000 };
    draw(); look();
  });
}
