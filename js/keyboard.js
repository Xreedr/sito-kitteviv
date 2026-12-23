// Tastiera sullo schermo per la vista TV, come nell'app. Si apre con OK su un campo di testo
// e prende il posto di quella della TV, che su certi browser copre la pagina o non si apre.
import { h, topLayer } from './ui.js';
import { t } from './i18n.js';
import { isTV, keyName, BACK_KEYS } from './remote.js';

const TEXT = 'input:not([type="checkbox"])';
const LETTERS = ['abcdefghij', 'klmnopqrst', 'uvwxyz.-_@', '1234567890'];
const SYMBOLS = '!?#$%&*+=/'; // servono solo nelle password
let close = null;

const isText = el => Boolean(el && el.matches && el.matches(TEXT));
const lock = el => { el.readOnly = true; }; // così la TV non apre la sua

function change(input, value) {
  input.value = value.slice(0, input.maxLength > 0 ? input.maxLength : 80);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function openKeyboard(input) {
  if (close) close();
  const secret = input.type === 'password';
  let caps = false;
  const shown = h('p.keys-text', { 'aria-live': 'polite' });
  const draw = () => {
    const v = input.value;
    shown.textContent = (secret && input.type === 'password' ? '•'.repeat(Math.max(0, v.length - 1)) + v.slice(-1) : v) || ' ';
  };
  const type = c => { change(input, input.value + c); draw(); };
  const key = c => h('button.key', { type: 'button', onclick: e => type(e.currentTarget.textContent) }, c);
  const rows = [...LETTERS, ...(secret ? [SYMBOLS] : [])].map(r => h('.keys-row', {}, [...r].map(key)));
  const wide = (label, onclick, look = '') => h(`button.key.key-wide${look}`, { type: 'button', onclick }, label);
  const capital = wide(t('capitals'), () => {
    caps = !caps;
    capital.setAttribute('aria-pressed', String(caps));
    for (const k of box.querySelectorAll('.key:not(.key-wide)')) k.textContent = caps ? k.textContent.toUpperCase() : k.textContent.toLowerCase();
  });
  capital.setAttribute('aria-pressed', 'false');
  const erase = () => { change(input, input.value.slice(0, -1)); draw(); };
  const label = input.getAttribute('aria-label') || (input.labels && input.labels[0] && input.labels[0].firstElementChild || {}).textContent
    || (input.labels && input.labels[0] || {}).textContent || input.placeholder;
  const box = h('.keys', { role: 'dialog', 'aria-label': label },
    h('p.keys-label', {}, label), shown, ...rows,
    h('.keys-row', {}, capital, wide(t('space'), () => type(' ')), wide(t('erase'), erase), wide(t('done'), () => { close(); submit(input); }, '.key-main')));

  // Prima di tutti gli altri: con la tastiera aperta Indietro chiude lei, non il menu che sta sotto.
  const onKey = e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (BACK_KEYS.includes(e.keyCode) || keyName(e) === 'Escape') close();
    else if (keyName(e) === 'Backspace') erase();
    else if (e.key && e.key.length === 1 && e.key !== ' ') type(e.key); // una tastiera vera collegata alla TV
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  close = () => {
    removeEventListener('keydown', onKey, true);
    box.remove();
    close = null;
    if (input.isConnected) input.focus();
  };
  addEventListener('keydown', onKey, true);
  // Dentro il menu del campo, se c'è: un clic qui non deve chiuderlo.
  (input.closest('.float') || topLayer()).append(box);
  draw();
  rows[0].firstElementChild.focus();
}

// "Fatto": passa al campo vuoto dopo, o conferma come farebbe Invio.
function submit(input) {
  const fields = [...input.form.querySelectorAll(TEXT)];
  const empty = fields.slice(fields.indexOf(input) + 1).find(x => !x.value);
  if (empty) { empty.focus(); openKeyboard(empty); return; }
  const go = input.form.querySelector('button:not([type="button"])');
  if (go) go.click();
  else input.form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); // la ricerca non ha un pulsante
}

if (isTV()) document.querySelectorAll(TEXT).forEach(lock);
document.addEventListener('focusin', e => { if (isTV() && isText(e.target)) lock(e.target); });
addEventListener('keydown', e => {
  if (close || !isTV() || !isText(e.target) || keyName(e) !== 'Enter') return;
  e.preventDefault();
  e.stopPropagation();
  openKeyboard(e.target);
}, true);
document.addEventListener('click', e => { if (isTV() && isText(e.target) && !close) { lock(e.target); openKeyboard(e.target); } });
