// Philips (Titan OS e simili): nel suo browser le frecce spostano un puntatore di pochi pixel e OK è un clic.
// I tasti al sito non arrivano, nemmeno in modalità 123. Qui ogni spostamento torna una freccia e il clic un OK.
// Se invece arrivano i numeri, valgono 2 4 6 8 come frecce, 5 come OK e 0 come Indietro.
// Va caricato per primo: quello che manda la TV si ferma qui e gli altri vedono solo il tasto tradotto.
const NUMBERS = { 2: 'ArrowUp', 4: 'ArrowLeft', 6: 'ArrowRight', 8: 'ArrowDown', 5: 'Enter' };
const BACK = 461; // il codice di Indietro che il resto del sito conosce già
const root = document.documentElement;
const isTV = () => root.classList.contains('tv');

function press(key, repeat) {
  const target = document.activeElement || document.body;
  const fake = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
  if (key === 'GoBack') Object.defineProperty(fake, 'keyCode', { value: BACK });
  const handled = !target.dispatchEvent(fake);
  // Un tasto finto non preme i pulsanti da solo.
  if (key === 'Enter' && !handled && !repeat && target !== document.body) target.click();
  return handled;
}

function onKey(e) {
  if (!e.isTrusted || !isTV() || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.keyCode >= 37 && e.keyCode <= 40) { root.classList.remove('puntatore'); return; } // qui le frecce arrivano: il puntatore è un'altra cosa
  const number = e.keyCode >= 48 && e.keyCode <= 57 ? e.keyCode - 48 : null;
  const key = number === 0 || e.keyCode === 8 ? 'GoBack' : NUMBERS[number];
  if (!key) return;
  e.stopImmediatePropagation();
  if (press(key, e.repeat) || number !== null) e.preventDefault();
}

// ── Il puntatore ──

// Le fonti che si comandano solo con il puntatore se lo tengono (player-bar.js).
const ours = () => isTV() && root.classList.contains('puntatore') && !document.querySelector('.by-pointer');

let x = null, y = null;                    // dov'era il puntatore
let way = '', movedAt = 0, stepAt = 0, steps = 0;

// Una pressione è un passo. Tenendo premuto gli spostamenti arrivano fitti: il secondo passo aspetta un po', poi si va a ritmo.
function step(dx, dy, now) {
  if (Boolean(dx) === Boolean(dy)) return; // fermo, o in diagonale: non è una freccia
  const to = dx ? (dx < 0 ? 'ArrowLeft' : 'ArrowRight') : dy < 0 ? 'ArrowUp' : 'ArrowDown';
  const held = to === way && now - movedAt < 120;
  way = to;
  movedAt = now;
  if (!held) steps = 0;
  else if (now - stepAt < (steps === 1 ? 450 : 160)) return;
  steps++;
  stepAt = now;
  press(to, held);
}

function onPointer(e) {
  if (!e.isTrusted) return; // i clic che facciamo noi passano
  if (!ours()) { x = null; return; }
  e.stopImmediatePropagation();
  if (e.type.startsWith('pointer')) return; // annullarli farebbe sparire i "mouse" che seguono
  e.preventDefault();
  if (e.type === 'mousedown') press('Enter', false);
  else if (e.type === 'wheel') step(e.deltaX, e.deltaY, e.timeStamp);
  else if (e.type === 'mousemove') {
    const dx = x === null ? e.movementX || 0 : e.screenX - x;
    const dy = x === null ? e.movementY || 0 : e.screenY - y;
    x = e.screenX;
    y = e.screenY;
    step(dx, dy, e.timeStamp);
  }
}

if (/NETTV\/|TitanOS\/|WhaleTV\//.test(navigator.userAgent)) {
  root.classList.add('puntatore');
  addEventListener('keydown', onKey, true);
  for (const type of ['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'click', 'dblclick', 'contextmenu', 'wheel']) {
    addEventListener(type, onPointer, { capture: true, passive: false });
  }
  addEventListener('resize', () => { x = null; }); // entrando a schermo intero la pagina si sposta sotto il puntatore
}
