// Il video sulla TV: riempie lo schermo e si comanda con il telecomando, come nell'app (tv/src/app.rs).
// Il player sta in un altro sito e i tasti non gli arrivano: i comandi sono nostri. Per spostarsi, o per
// riprendere dopo la pausa, il player si riapre dal minuto giusto.
import { h, clock, chapterCuts } from './ui.js';
import { chapterAt } from './chapters.js';
import { t } from './i18n.js';
import { keyName, BACK_KEYS } from './remote.js';

const STEP = 10;
const KEYS = {
  Enter: 'ok', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Escape: 'back', GoBack: 'back',
  MediaPlayPause: 'play', MediaPlay: 'play', MediaPause: 'play', MediaStop: 'back',
  MediaFastForward: 'forward', MediaRewind: 'rewind', MediaTrackNext: 'next', ChannelUp: 'next', PageUp: 'next',
};
const CODES = { 415: 'play', 19: 'play', 10252: 'play', 413: 'back', 417: 'forward', 412: 'rewind', 427: 'next', 33: 'next' };
const actionOf = e => (BACK_KEYS.includes(e.keyCode) ? 'back' : CODES[e.keyCode] || KEYS[keyName(e)]);

// player: { state(), chapters(), chapter(x), toggle(), seek(t), next(), audio(), stay(), give() }
// state(): { t, d, paused, ours, next, audio, name }   ours: false con le fonti che non dicono il minuto
export function playerBar(screen, player) {
  let open = false;
  let mode = 'off';       // 'time': solo la barra. 'buttons': si sceglie un pulsante
  let target = null;      // minuto scelto e non ancora applicato: più pressioni diventano un salto solo
  let hideTimer, seekTimer, hintTimer;

  const make = (label, onclick) => h('button.btn.btn-soft', { type: 'button', onclick }, label);
  const buttons = {
    pause: make('', () => { apply(); player.toggle(); show('buttons'); }),
    back: make(`−${STEP} s`, () => jump(-STEP, 'buttons')),
    on: make(`+${STEP} s`, () => jump(STEP, 'buttons')),
    audio: make('', () => { apply(); player.audio(); show('buttons'); }),
    next: make(t('next_episode'), () => player.next()),
  };
  const fill = h('span'), time = h('span.bar-time');
  const line = h('.bar-line', { 'aria-hidden': 'true' }, fill);
  let cuts = null;
  const el = h('.player-bar', { hidden: true }, line,
    h('.bar-buttons', {}, buttons.pause, buttons.back, buttons.on, time, buttons.audio, buttons.next));
  const hintName = h('strong'), hintText = h('span');
  const hint = h('.player-hint', { role: 'status', hidden: true }, hintName, hintText);
  screen.append(el, hint);

  function draw() {
    const now = player.state(), at = target == null ? now.t : target;
    screen.classList.toggle('by-pointer', open && !now.ours); // sulle Philips lascia il puntatore al player
    el.hidden = !(open && now.ours && !screen.querySelector('.up-next') && (mode !== 'off' || now.paused || target != null));
    fill.style.width = `${now.d ? Math.min(100, at / now.d * 100) : 0}%`;
    const list = player.chapters();
    if (cuts !== list) { cuts = list; line.replaceChildren(fill, ...chapterCuts(list)); }
    time.textContent = now.d ? `${clock(at)} / ${clock(now.d)}${list.length ? `, ${player.chapter(chapterAt(list, at))}` : ''}` : '';
    buttons.pause.textContent = t(now.paused ? 'bar_play' : 'bar_pause');
    buttons.audio.textContent = t(now.audio === 'it' ? 'audio_it' : 'audio_en');
    buttons.next.hidden = !now.next;
    hintName.textContent = now.name;
  }
  function show(what) {
    mode = what;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(rest, what === 'time' ? 3000 : 10000);
    draw();
    if (what === 'time') screen.focus();
    else if (!el.contains(document.activeElement)) buttons.pause.focus();
  }
  function rest() {
    clearTimeout(hideTimer);
    mode = 'off';
    if (open && !screen.querySelector('.up-next')) screen.focus();
    draw();
  }
  function jump(by, what) {
    const { t: at, d } = player.state();
    if (!d) return;
    target = Math.max(0, Math.min(d - 5, (target == null ? at : target) + by));
    clearTimeout(seekTimer);
    seekTimer = setTimeout(apply, 900);
    show(what);
  }
  function apply() {
    clearTimeout(seekTimer);
    if (target == null) return;
    const at = target;
    target = null;
    player.seek(at);
    draw();
  }
  function move(by) {
    const all = Object.keys(buttons).map(k => buttons[k]).filter(b => !b.hidden);
    const i = all.indexOf(document.activeElement);
    all[Math.max(0, Math.min(all.length - 1, i + by))].focus();
    show('buttons');
  }

  function press(action, repeat) {
    const { ours, next } = player.state();
    if (action === 'next') { if (next) player.next(); return; }
    if (action === 'back') { if (mode === 'buttons') rest(); else leave(); return; }
    if (!ours) { if (action === 'ok') player.give(); return; }
    if (action === 'play' || (action === 'ok' && mode !== 'buttons')) { if (!repeat) { apply(); player.toggle(); show('time'); } return; }
    if (action === 'forward' || action === 'rewind') { jump(action === 'forward' ? STEP : -STEP, 'time'); return; }
    if (mode === 'buttons') {
      if (action === 'ok') { if (!repeat && document.activeElement.click) document.activeElement.click(); }
      else if (action === 'left' || action === 'right') move(action === 'left' ? -1 : 1);
      else show('time');
    } else if (action === 'left' || action === 'right') jump(action === 'left' ? -STEP : STEP, 'time');
    else show('buttons');
  }

  // Prima di remote.js, che sposterebbe la selezione sulla pagina coperta dal video.
  addEventListener('keydown', e => {
    if (!open || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const action = actionOf(e);
    if (!action) return;
    const counting = screen.querySelector('.up-next');
    if (counting && action !== 'back') return; // tra i pulsanti del prossimo episodio ci si muove come nella pagina
    e.preventDefault();
    e.stopPropagation();
    if (counting) { player.stay(); screen.focus(); return; }
    if (action !== 'back' && !document.fullscreenElement && screen.requestFullscreen) {
      const asked = screen.requestFullscreen(); // toglie anche la barra del browser, se la TV lo concede
      if (asked) asked.catch(() => {});
    }
    press(action, e.repeat);
  }, true);
  document.addEventListener('fullscreenchange', () => { if (open && !document.fullscreenElement) leave(); });
  // Se il player si prende la selezione, i tasti finirebbero a lui.
  addEventListener('blur', () => setTimeout(() => {
    const active = document.activeElement;
    if (open && player.state().ours && active && active.tagName === 'IFRAME') screen.focus();
  }, 0));

  function enter() {
    open = true;
    document.body.classList.add('cinema');
    if (!screen.querySelector('.up-next')) screen.focus();
    hintText.textContent = t(player.state().ours ? 'bar_hint' : 'bar_hint_other');
    hint.hidden = false;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hint.hidden = true; }, 7000);
    draw();
  }
  function leave() {
    apply();
    open = false;
    hint.hidden = true;
    rest();
    document.body.classList.remove('cinema');
    if (document.fullscreenElement) document.exitFullscreen();
    screen.focus();
  }
  // Cambiando episodio o fonte il minuto scelto per il video di prima non vale più.
  const reset = () => { clearTimeout(seekTimer); target = null; draw(); };
  return { enter, draw, reset, isOpen: () => open };
}
