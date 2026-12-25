// Telecomando della TV: le frecce spostano la selezione, OK apre, Indietro chiude.
// Funziona anche con la tastiera del computer, quando qualcosa è già selezionato con Tab.
import './philips.js';

// ── Vista TV ──
// Si riconosce dal nome del browser. Dove il browser non lo dice si accende dal profilo, o con ?tv=1.
const TV_NAMES = /SMART-?TV|\bLGE\b|LG Browser|Tizen.*TV|Web0S|webOS|NetCast|HbbTV|VIDAA|BRAVIA|Viera|NETTV|TitanOS|GoogleTV|Android TV|CrKey|\bAFT\w+|\bTV\b/i;
const asked = new URLSearchParams(location.search).get('tv');
const remembered = {
  get() { try { return localStorage.getItem('ms_tv'); } catch { return null; } },
  set(on) { try { localStorage.setItem('ms_tv', on ? '1' : '0'); } catch { /* memoria bloccata */ } },
};
if (asked) remembered.set(asked === '1');
export const isTV = () => document.documentElement.classList.contains('tv');
export function setTV(on) {
  remembered.set(on);
  document.documentElement.classList.toggle('tv', on);
}
document.documentElement.classList.toggle('tv', (remembered.get() || (TV_NAMES.test(navigator.userAgent) ? '1' : '0')) === '1');

// ── Cosa si può selezionare ──

const FOCUSABLE = 'a[href], button, input, select, [tabindex="0"]';
const WAYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
export const BACK_KEYS = [461, 10009]; // LG e Samsung
// Certi telecomandi mandano solo il numero del tasto, senza il nome.
const CODES = { 13: 'Enter', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown' };
export const keyName = e => (!e.key || e.key === 'Unidentified' ? CODES[e.keyCode] || '' : e.key);

// Un menu aperto, il prossimo episodio o la scheda del titolo tengono la selezione al loro interno.
const scope = () => document.querySelector('.keys') || document.querySelector('.float, .up-next') || document.querySelector('dialog[open]') || document.body;

function visible(el) {
  if (el.disabled || el.tabIndex < 0 || el.closest('.skip, .preview, [aria-hidden="true"]')) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === 'visible';
}
const candidates = () => [...scope().querySelectorAll(FOCUSABLE)].filter(visible);

// ── Spostarsi ──

const gap = (a1, a2, b1, b2) => Math.max(0, b1 - a2, a1 - b2);

function nearest(from, list, way, column = null) {
  const across = way === 'left' || way === 'right';
  let best = null, bestScore = Infinity;
  for (const el of list) {
    const r = el.getBoundingClientRect();
    const ahead = { up: from.top - r.bottom, down: r.top - from.bottom, left: from.left - r.right, right: r.left - from.right }[way];
    if (ahead < -8) continue; // non sta da quella parte
    const aside = across ? gap(from.top, from.bottom, r.top, r.bottom) : gap(from.left, from.right, r.left, r.right);
    if (across && aside > 40 && el.closest('.side, .stage') === column) continue; // niente salti in diagonale
    const centre = across
      ? Math.abs((from.top + from.bottom) - (r.top + r.bottom)) / 2
      : Math.abs(from.left - r.left);
    // Prima la riga più vicina, poi l'elemento più allineato. A destra e a sinistra si resta sulla stessa riga.
    const score = Math.max(0, ahead) + (across ? aside * 4 : Math.min(aside, 300) / 2) + Math.min(centre, 1000) / 50;
    if (score < bestScore) { best = el; bestScore = score; }
  }
  return best;
}

function next(current, way) {
  const from = current.getBoundingClientRect();
  const all = candidates().filter(el => el !== current);
  const across = way === 'left' || way === 'right';

  // La X di una locandina salvata sta sopra la locandina: ci si arriva con Su e si torna con Giù.
  const saved = current.closest('.saved');
  if (saved && way === 'up' && current.matches('.saved-link')) { const x = saved.querySelector(':scope > .round'); if (x) return x; }
  if (saved && way === 'down' && current.matches('.round')) return saved.querySelector('.saved-link');

  const track = current.closest('.track');
  if (track && across) return nearest(from, all.filter(el => track.contains(el)), way);

  // Si resta nella stessa colonna finché c'è qualcosa; la barra in alto si raggiunge solo dalla cima.
  const group = current.closest('.bar, .side, .stage, .similar');
  const near = all.filter(el => el.closest('.bar, .side, .stage, .similar') === group);
  const column = current.closest('.side, .stage');
  const found = nearest(from, near, way, column);
  if (found) return found;
  const others = all.filter(el => !near.includes(el));
  if (across) return group && group.matches('.bar') ? null : nearest(from, others.filter(el => !el.closest('.bar')), way, column);
  // La barra è fissa: conta solo quale voce sta sopra, non quanto si è scorso.
  const inBar = others.filter(el => el.closest('.bar'));
  if (way === 'up' && inBar.length) {
    const x = r => (r.left + r.right) / 2;
    const far = el => Math.abs(x(el.getBoundingClientRect()) - x(from));
    return inBar.reduce((a, b) => (far(a) <= far(b) ? a : b));
  }
  // Su e Giù portano alla colonna che sta davvero sopra o sotto, non a quella di fianco.
  const inLine = others.filter(el => {
    const place = el.closest('.side, .stage'), r = place && place.getBoundingClientRect();
    return !r || gap(from.left, from.right, r.left, r.right) === 0;
  });
  return nearest(from, inLine, way) || nearest(from, others, way);
}

// Primo passo: il pulsante principale, o la prima cosa sullo schermo.
function first() {
  const seen = candidates().filter(el => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && !el.closest('.bar, .top');
  });
  return seen.find(el => el.matches('.btn-main')) || seen[0] || candidates()[0];
}

// I browser vecchi non conoscono :focus-visible e danno errore: lì, fuori dalla vista TV, le frecce scorrono e basta.
const selectedByKeys = el => { try { return el.matches(':focus-visible'); } catch { return false; } };

let byKeys = false;  // l'ultimo gesto è stato una freccia
let repeating = false;
let last = null;     // dov'era la selezione: se la pagina si ridisegna si riparte da lì
let picking = null;  // elenco a discesa aperto con il puntatore: le frecce sono sue

document.addEventListener('focusin', e => {
  const el = e.target;
  if (el.matches('main')) { last = null; return; }
  last = el.getBoundingClientRect();
  if (!byKeys) return;
  el.scrollIntoView({
    block: 'center', inline: 'nearest',
    behavior: repeating || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  });
});
addEventListener('pointerdown', e => { byKeys = false; picking = e.target.closest ? e.target.closest('select') : null; }, true);
addEventListener('change', () => { picking = null; }, true);
addEventListener('hashchange', () => { last = null; });
addEventListener('keydown', e => { if (WAYS[keyName(e)]) { byKeys = true; repeating = e.repeat; } }, true);

document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const active = document.activeElement;
  const nothing = !active || active === document.body || active.matches('main, dialog');

  if (BACK_KEYS.includes(e.keyCode)) { goBack(e); return; }

  if (isTV() && keyName(e) === 'Enter' && active && active.matches('select') && picking !== active) {
    // Sulla TV l'elenco a discesa del browser spesso non si apre: OK passa alla voce dopo.
    e.preventDefault();
    active.selectedIndex = (active.selectedIndex + 1) % active.options.length;
    active.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }

  const way = WAYS[keyName(e)];
  if (!way) return;
  if (!isTV()) {
    // Al computer le frecce scorrono la pagina e muovono il cursore nei campi, come sempre.
    if (nothing || active.matches('input, select') || !selectedByKeys(active)) return;
  } else if (picking === active) return;
  else if (active && active.matches('input:not([type="checkbox"])') && (way === 'left' || way === 'right')) return;

  let from = nothing ? null : active;
  if (nothing && last) {
    // Quello selezionato è stato ridisegnato: si riparte dal più vicino al suo posto.
    const middle = r => [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
    const [x, y] = middle(last);
    const far = el => { const [a, b] = middle(el.getBoundingClientRect()); return Math.hypot(a - x, b - y); };
    from = candidates().reduce((a, b) => (a && far(a) <= far(b) ? a : b), null);
  }
  const target = from ? next(from, way) || (nothing ? from : null) : first();
  e.preventDefault();
  if (target) target.focus({ preventScroll: true });
  else if (way === 'down' || way === 'up') scrollBy({ top: (way === 'down' ? 1 : -1) * innerHeight * 0.6, behavior: 'smooth' });
});

// Sulla TV qualcosa è selezionato fin da subito: certi browser mandano i tasti solo a una pagina che ha già il focus.
if (isTV()) {
  let tries = 0;
  const start = setInterval(() => {
    const active = document.activeElement;
    const free = !active || active === document.body || active.matches('main');
    const target = free && first();
    if (target) { window.focus(); target.focus({ preventScroll: true }); }
    if (!free || target || ++tries > 40) clearInterval(start);
  }, 250);
}

// Indietro sui telecomandi che lo mandano alla pagina: prima chiude i menu, poi torna alla pagina di prima.
function goBack(e) {
  if (document.fullscreenElement) { e.preventDefault(); document.exitFullscreen(); return; }
  const over = document.querySelector('.sheet-similar[open]');
  if (over && !document.querySelector('.float')) { e.preventDefault(); over.close(); return; }
  if (document.querySelector('.float, .genres-open')) {
    e.preventDefault();
    (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    return;
  }
  // Dalla home senza niente di aperto decide la TV, che di solito esce.
  if (/home\.html$/.test(location.pathname) && location.hash.length < 2) return;
  e.preventDefault();
  history.back();
}
