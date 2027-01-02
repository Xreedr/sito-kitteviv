// Mattoni dell'interfaccia usati da tutte le pagine.
import { CAT, CAT_K } from './brand.js';
import { t, tn } from './i18n.js';
import { image, isOut, airDate } from './tmdb.js';

// h('a.card', { href }, figli…): crea elementi senza passare da innerHTML, così i testi sono sempre sicuri.
export function h(spec, props = {}, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter(c => c != null && c !== false && c !== ''));
  return el;
}

export const focusOn = el => { if (el) el.focus({ preventScroll: true }); };
export const removeIn = (box, selector) => { const el = box.querySelector(selector); if (el) el.remove(); };

const SVG = 'http://www.w3.org/2000/svg';
function svg(viewBox, d, className, filled) {
  const el = document.createElementNS(SVG, 'svg');
  el.setAttribute('viewBox', viewBox);
  el.setAttribute('class', className);
  el.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', filled ? 'currentColor' : 'none');
  if (!filled) path.setAttribute('stroke', 'currentColor');
  el.append(path);
  return el;
}

const FILLED = {
  play: 'M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z',
  pause: 'M7 4h3.5v16H7zM13.5 4H17v16h-3.5z', stop: 'M6 6h12v12H6z',
  next: 'M5 5v14a1 1 0 0 0 1.5.84L17 13.2V20h3V4h-3v6.8L6.5 4.16A1 1 0 0 0 5 5z',
};
const LINES = {
  plus: 'M12 5v14M5 12h14', check: 'M5 12.5l4.5 4.5L19 7.5', close: 'M6 6l12 12M18 6L6 18',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5',
  home: 'M4 11l8-7 8 7v9h-6v-6h-4v6H4z', film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 12h16', tv: 'M3 7h18v12H3zM8 3l4 4 4-4',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', list: 'M4 6h16M4 12h16M4 18h10',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c.8-4 4-6 8-6s7.2 2 8 6',
  cast: 'M3 8.5V5h18v14h-6.5M3 12.5a6.5 6.5 0 0 1 6.5 6.5M3 16a3 3 0 0 1 3 3',
  restart: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
};
export const icon = name => (FILLED[name]
  ? svg('0 0 24 24', FILLED[name], 'icon', true)
  : svg('0 0 24 24', LINES[name], 'icon'));

export const brandMark = () => svg('0 0 324 350', CAT_K, 'brand-k', true);
export const brand = href => h('a.brand', { href, 'aria-label': 'Kitteviv' },
  brandMark(), h('span', { 'aria-hidden': 'true' }, 'itteviv'));

// La riga dei progressi: il gatto sta nel punto esatto in cui ti sei fermato.
export function tail(ratio, { size = 'small', walk = false } = {}) {
  const el = h(`span.tail.tail-${size}`, { 'aria-hidden': 'true' },
    h('span.tail-done'), svg('82 0 218 160', CAT, 'tail-cat', true));
  if (walk) el.classList.add('tail-walk');
  setTail(el, ratio);
  return el;
}
export function setTail(el, ratio) {
  el.style.setProperty('--p', `${(ratio * 100).toFixed(2)}%`);
  el.classList.toggle('tail-empty', !ratio);
}

export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const pad = n => String(n).padStart(2, '0');
  const hours = Math.floor(s / 3600), minutes = Math.floor(s / 60) % 60;
  return hours ? `${hours}:${pad(minutes)}:${pad(s % 60)}` : `${minutes}:${pad(s % 60)}`;
}
export const timeLeft = video => tn('min_left', Math.max(1, Math.round((video.d - video.t) / 60)));

// I capitoli di js/chapters.js: tagli sulla riga del tempo e una fila di pulsanti per andarci.
export const chapterName = (x, type) => t(x.name === 'main' ? `chapter_main_${type}` : `chapter_${x.name}`);
export const chapterCuts = list => list.slice(1).map(x => {
  const cut = h('span.cut', { 'aria-hidden': 'true' });
  cut.style.left = `${x.from / list[list.length - 1].to * 100}%`;
  return cut;
});
export const chapterButtons = (list, type, go) => h('.chapters', { role: 'group', 'aria-label': t('chapters') }, list.map(x =>
  h('button', { type: 'button', onclick: () => go(Math.ceil(x.from)) }, h('span', {}, chapterName(x, type)), h('span.chapter-at', {}, clock(x.from)))));
export function markChapter(row, list, now) {
  [...row.children].forEach((b, i) => {
    if (list[i] === now) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  });
}

// look: 'main' (azione principale) o 'soft'
export function button(label, { look = 'soft', iconName, href, ...props } = {}) {
  const content = [iconName && icon(iconName), h('span', {}, label)];
  return href
    ? h(`a.btn.btn-${look}`, { href, ...props }, content)
    : h(`button.btn.btn-${look}`, { type: 'button', ...props }, content);
}
// In attesa: il pulsante si blocca, dentro cammina la riga e il testo dice cosa sta succedendo.
export function busy(btn, label) {
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  const line = tail(0.3);
  line.classList.add('tail-loop');
  btn.replaceChildren(line, h('span', {}, label));
}
export function ready(btn, label) {
  btn.disabled = false;
  btn.removeAttribute('aria-busy');
  btn.replaceChildren(h('span', {}, label));
}
export const iconButton = (label, iconName, onclick, className = '') =>
  h(`button.round${className && '.' + className}`, { type: 'button', 'aria-label': label, title: label, onclick }, icon(iconName));

// Dentro una finestra modale il resto della pagina è bloccato: avvisi e menu vanno messi lì.
// "Salta al contenuto": primo elemento di ogni pagina, visibile solo col focus.
{
  const main = document.querySelector('main');
  if (main) {
    if (!main.id) main.id = 'contenuto';
    if (!main.hasAttribute('tabindex')) main.tabIndex = -1;
    document.body.prepend(h('a.skip', { href: `#${main.id}`, onclick: e => { e.preventDefault(); main.focus(); } }, t('skip_to_content')));
  }
}

export const topLayer = () => document.querySelector('dialog[open]') || document.body;

// Gli avvisi entrano in una zona che esiste già, così i lettori di schermo li leggono.
const liveArea = layer => {
  let area = layer.querySelector(':scope > .toast-area');
  if (!area) layer.append(area = h('.toast-area', { role: 'status', 'aria-live': 'polite' }));
  return area;
};
liveArea(document.body);

let toastTimer;
export function toast(text, onUndo, art) {
  removeIn(document, '.toast');
  clearTimeout(toastTimer);
  const el = h('.toast', {}, art && h('img', { src: `img/${art}.svg`, alt: '', width: 96, height: 72 }), h('span', {}, text),
    onUndo && h('button', { type: 'button', onclick: () => { el.remove(); onUndo(); } }, t('undo')));
  const area = liveArea(topLayer());
  setTimeout(() => area.append(el), 30);
  toastTimer = setTimeout(() => el.remove(), onUndo ? 7000 : Math.max(3000, text.length * 70));
}

// art: il nome di un'illustrazione in img/ (elenco in DESIGN.md), facoltativa.
export const message = (text, retry, art) => h('.message', {},
  art && h('img.message-art', { src: `img/${art}.svg`, alt: '', width: 200, height: 150 }),
  h('p', {}, text),
  retry && button(t('retry'), { iconName: 'restart', onclick: retry }));
// Queste due servono quando la rete manca: si scaricano prima.
addEventListener('load', () => { for (const art of ['errore', 'senza-connessione']) new Image().src = `img/${art}.svg`; });

// Elenco episodi, uguale nella scheda e accanto al player.
export function episodeRow(ep, { href, video, current, onSeen, onclick }) {
  const name = ep.name || t('episode_n', { n: ep.episode_number });
  const future = !isOut(ep);
  const note = future ? t('airs_on', { d: airDate(ep) })
    : video.ratio ? timeLeft(video)
      : ep.runtime ? `${ep.runtime} min` : '';
  const body = [
    h('span.ep-still', {},
      h('img', { src: image(ep.still_path, 'w300') || 'img/sfondo-vuoto.svg', alt: '', loading: 'lazy' }),
      video.ratio ? tail(video.ratio) : null),
    h('span.ep-text', {}, h('span.ep-name', {}, `${ep.episode_number}. ${name}`), h('span.ep-note', {}, note)),
  ];
  const seenLabel = t(video.seen ? 'mark_unseen' : 'mark_seen');
  return h(`li.ep${current ? '.ep-current' : ''}${future ? '.ep-future' : ''}`, {},
    future ? h('span.ep-link', {}, body) : h('a.ep-link', { href, onclick, 'aria-current': current && 'true' }, body),
    !future && h(`button.ep-seen${video.seen ? '.is-seen' : ''}`,
      { type: 'button', 'aria-label': `${seenLabel}: ${name}`, title: seenLabel, onclick: onSeen }, icon('check')));
}

// ── Tira giù per aggiornare ──
// Nel browser il gesto c'è già. Nell'app aggiunta alla schermata Home no: lo aggiungiamo noi.
const PULL = 80; // px da tirare per aggiornare
export function pullToRefresh() {
  const spin = h('.pull', { 'aria-hidden': 'true' }, icon('restart'));
  document.body.append(spin);
  // Un riquadro che scorre per conto suo (menu, lista episodi) e non è in cima: il gesto è suo.
  const insideScrolled = el => { for (; el && el !== document.body; el = el.parentElement) if (el.scrollTop > 0) return true; return false; };
  let startY = null, dist = 0;
  const reset = () => { startY = null; dist = 0; spin.style.removeProperty('--pull'); spin.classList.remove('pull-ready'); };
  addEventListener('touchstart', e => {
    const ok = e.touches.length === 1 && scrollY <= 0 && !document.querySelector('dialog[open]') && !insideScrolled(e.target);
    startY = ok ? e.touches[0].clientY : null;
  }, { passive: true });
  addEventListener('touchmove', e => {
    if (startY === null) return;
    if (scrollY > 0) { reset(); return; }
    dist = Math.max(0, e.touches[0].clientY - startY);
    spin.style.setProperty('--pull', Math.min(dist, PULL * 1.5));
    spin.classList.toggle('pull-ready', dist > PULL);
  }, { passive: true });
  addEventListener('touchend', () => {
    if (dist > PULL) { spin.classList.add('pull-loading'); location.reload(); } else reset();
  });
  addEventListener('touchcancel', reset);
}
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) pullToRefresh();

// ── Locandine e righe ──

export const picture = (src, props) => (src ? h('img', { src, alt: '', loading: 'lazy', ...props }) : null);
// Quando TMDB non ha l'immagine: una locandina o uno sfondo vuoti, mai un buco.
const EMPTY_POSTER = 'img/locandina-vuota.svg';
export const EMPTY_BACKDROP = 'img/sfondo-vuoto.svg';

// Il titolo è già stampato sulla locandina: lo scriviamo noi solo quando la locandina manca.
export const cover = (poster, name) => [picture(poster || EMPTY_POSTER), !poster && h('span.card-name', {}, name)];

export const posterCard = (x, href, props) => h('a.card', { href, 'aria-label': x.name, 'data-title': JSON.stringify(x), ...props },
  cover(image(x.poster, 'w342'), x.name));

export function rail(items) {
  const track = h('.track', {}, items);
  const move = way => track.scrollBy({ left: way * track.clientWidth * 0.8, behavior: 'smooth' });
  const prev = h('button.arrow.arrow-prev', { type: 'button', tabindex: -1, 'aria-label': t('scroll_prev'), onclick: () => move(-1) }, icon('left'));
  const next = h('button.arrow.arrow-next', { type: 'button', tabindex: -1, 'aria-label': t('scroll_next'), onclick: () => move(1) }, icon('right'));
  const update = () => {
    prev.disabled = track.scrollLeft < 8;
    next.disabled = track.scrollLeft + track.clientWidth > track.scrollWidth - 8;
  };
  track.addEventListener('scroll', update, { passive: true });
  // Frecce sinistra e destra: il focus passa al titolo accanto.
  track.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const all = [...track.children];
    const pos = all.findIndex(x => x.contains(document.activeElement));
    const target = all[pos + (e.key === 'ArrowRight' ? 1 : -1)];
    if (pos < 0 || !target) return;
    e.preventDefault();
    const link = target.matches('a, button') ? target : target.querySelector('a, button');
    if (link) link.focus();
  });
  new ResizeObserver(update).observe(track);
  return h('.rail', {}, track, prev, next);
}
