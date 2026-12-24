// Philips con Titan OS: nel suo browser frecce e OK muovono un puntatore e al sito non arrivano mai.
// I numeri sì: qui 2 4 6 8 diventano frecce, 5 OK e 0 Indietro. Si accende premendo 4, 5, 6.
// Il tasto 1 non si usa: su certi telecomandi apre le informazioni della TV.
import { toast } from './ui.js';
import { t } from './i18n.js';

const ARROWS = { 2: 'ArrowUp', 4: 'ArrowLeft', 6: 'ArrowRight', 8: 'ArrowDown', 5: 'Enter' };
const BACK = 461; // il codice di Indietro che il resto del sito conosce già

const START = '456';
let typed = '';
let on = false;
try { on = localStorage.getItem('ms_numpad') === '1'; } catch { /* memoria bloccata: si riaccende a ogni pagina */ }

const isTV = () => document.documentElement.classList.contains('tv');

// Va caricato per primo: il tasto vero si ferma qui e gli altri vedono solo quello tradotto.
function translate(e) {
  if (!isTV() || e.altKey || e.ctrlKey || e.metaKey) return;
  const number = e.keyCode >= 48 && e.keyCode <= 57 ? e.keyCode - 48 : null;
  if (!on) {
    if (number === null) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    typed = (typed + number).slice(-START.length);
    if (typed !== START) return;
    on = true;
    try { localStorage.setItem('ms_numpad', '1'); } catch { /* vale per questa pagina */ }
    toast(t('numpad_on'));
    return;
  }
  const back = number === 0 || e.keyCode === 8;
  const key = back ? 'GoBack' : ARROWS[number];
  if (!key) return;
  const target = document.activeElement || document.body;
  const fake = new KeyboardEvent('keydown', { key, repeat: e.repeat, bubbles: true, cancelable: true });
  if (back) Object.defineProperty(fake, 'keyCode', { value: BACK });
  e.stopImmediatePropagation();
  const handled = !target.dispatchEvent(fake);
  if (handled || number !== null) e.preventDefault();
  // Un tasto finto non preme i pulsanti da solo.
  if (key === 'Enter' && !handled && !e.repeat && target !== document.body) target.click();
}

function hint() {
  if (isTV() && !on) toast(t('numpad_hint'));
}

if (/NETTV\/|TitanOS\//.test(navigator.userAgent)) {
  addEventListener('keydown', translate, true);
  addEventListener('load', () => setTimeout(hint, 1500));
}
