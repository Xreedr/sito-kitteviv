// Le novità, raccontate le prime volte che si apre Kitteviv. Con altre novità si cambia NEWS e il conto riparte.
import { currentUser } from './session.js';
import { t } from './i18n.js';
import { h, button, tail, chapterCuts } from './ui.js';
import { avatarSrc } from './avatar.js';

const NEWS = 'insieme', TIMES = 3;
const key = () => `ms_${currentUser()}_novita`;

// Quante volte si è già visto, da quello che c'è in memoria ("insieme:2").
export const timesSeen = saved => { const [what, n] = String(saved || '').split(':'); return what === NEWS ? Number(n) || 0 : 0; };

const cat = name => h('img.avatar', { src: avatarSrc(name), alt: '', width: 88, height: 88 });
const line = () => { const el = tail(0.4, { size: 'medium' }); el.lastChild.before(...chapterCuts([{ from: 0, to: 10 }, { from: 10, to: 25 }, { from: 25, to: 90 }, { from: 90, to: 100 }])); return el; };
const STEPS = [
  ['news_open', () => h('span.btn.btn-soft', {}, t('together'))],
  ['news_link', () => h('.news-cats', {}, cat('popcorn'), cat('corona'))],
  ['news_control', () => h('span.btn.btn-main', {}, t('resume'))],
  ['news_avatar', () => h('.news-cats', {}, cat('occhiali-3d'), cat('sciarpa'), cat('festa'))],
  ['news_chapters', line],
];

// Una volta per apertura, non a ogni pagina.
export function showNews() {
  const seen = timesSeen(localStorage.getItem(key()));
  if (seen >= TIMES || sessionStorage.getItem(key()) || document.querySelector('dialog[open]')) return;
  sessionStorage.setItem(key(), '1');
  const remember = n => localStorage.setItem(key(), `${NEWS}:${n}`);
  remember(seen + 1);

  const box = h('dialog.sheet.news', { 'aria-labelledby': 'news-title', onclose: () => box.remove() });
  const leave = () => { box.close(); box.remove(); };
  const draw = (picture, title, text, note, ...actions) => {
    box.replaceChildren(h('.news-art', { 'aria-hidden': 'true' }, picture), h('.news-text', { 'aria-live': 'polite' },
      note && h('p.note', {}, note), h('h2', { id: 'news-title' }, title), h('p', {}, text)), h('.actions', {}, ...actions));
    box.querySelector('.btn-main:not(span)').focus({ preventScroll: true });
  };
  const step = i => {
    const [name, picture] = STEPS[i], last = i === STEPS.length - 1;
    draw(picture(), t(name), t(`${name}_text`), t('news_step', { n: i + 1, tot: STEPS.length }),
      button(t(last ? 'news_done' : 'news_next'), { look: 'main', onclick: () => (last ? leave() : step(i + 1)) }),
      i > 0 && button(t('back'), { onclick: () => step(i - 1) }));
  };
  document.body.append(box);
  box.showModal();
  draw(h('.news-cats', {}, cat('popcorn'), cat('occhiali-3d'), cat('corona')), t('news_title'), t('news_text'), null,
    button(t('news_show'), { look: 'main', onclick: () => step(0) }),
    button(t('news_known'), { onclick: () => { remember(TIMES); leave(); } }));
}
