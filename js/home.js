// Catalogo: home, film, serie, generi, liste, ricerca e scheda del titolo.
// L'indirizzo dopo # dice cosa mostrare: #film, #genere/horror, #cerca/dune, #titolo/tv/1396…
import { requireSession, currentUser, logout } from './session.js';
import { showNews } from './novita.js';
import { AVATARS, avatarSrc, getAvatar, setAvatar } from './avatar.js';
import { t, tn, LANGS, getLang, setLang } from './i18n.js';
import {
  tmdb, titles, similarTitles, image, resize, titleDetails, pickLogo, pickTrailer, ageRating, seasonEpisodes, today, GENRES, genreNames,
} from './tmdb.js';
import {
  getHistory, findInHistory, putInHistory, dropFromHistory, playTarget, getVideo, setSeen, watchUrl, sync, syncSoon,
  getLists, syncLists, createList, deleteList, toggleInList, removeFromList, inList, getSearches, addSearch, dropSearch,
} from './store.js';
import { searchTitles, searchWithYear, correct, searchPerson } from './search.js';
import {
  h, icon, brand, tail, clock, timeLeft, button, iconButton, toast, topLayer, message, episodeRow,
  picture, cover, posterCard, rail, EMPTY_BACKDROP, focusOn, removeIn,
} from './ui.js';
import { isTV, setTV } from './remote.js';
import './keyboard.js';
import { castButton, listenForCast } from './cast.js';
import './tv-control.js';

requireSession();

const bar = document.getElementById('bar');
const tabs = document.getElementById('tabs');
const view = document.getElementById('view');
const sheet = document.getElementById('sheet');

const titleHref = x => `#titolo/${x.type}/${x.id}`;
const isTitle = hash => hash.startsWith('titolo/');
const here = () => {
  const hash = location.hash.slice(1);
  try { return decodeURIComponent(hash); } catch { return hash; } // un % fuori posto, da un link copiato male
};

// ── Barre di navigazione ──

const PAGES = [['', 'home', 'home'], ['film', 'movies', 'film'], ['serie', 'shows', 'tv'], ['generi', 'genres', 'grid'], ['liste', 'lists', 'list']];
let searchInput, genresNav;

// I generi non hanno una pagina: il loro pulsante allunga la barra in alto.
const pageLink = (hash, ...content) => (hash === 'generi'
  ? h('button', { type: 'button', 'data-page': hash, 'aria-expanded': 'false', 'aria-controls': 'genres', onclick: e => toggleGenres(e.currentTarget) }, ...content)
  : h('a', { href: `#${hash}`, 'data-page': hash }, ...content));

function buildBars() {
  searchInput = h('input.input', { type: 'search', placeholder: t('search_short'), 'aria-label': t('search'), autocomplete: 'off', enterkeyhint: 'search',
    oninput: onSearch,
    // Un tocco sul campo vuoto apre le ricerche recenti. Con Tab no: il focus da solo non cambia pagina.
    onclick: () => { if (!searchInput.value && here() !== 'cerca') location.hash = '#cerca'; },
    onkeydown: e => {
      if (e.key !== 'ArrowDown') return;
      const first = view.querySelector('.search-results a, .search-results button');
      if (first) { e.preventDefault(); first.focus(); }
    },
  });
  genresNav = h('nav.genres', { id: 'genres', 'aria-label': t('genres'), onclick: e => { if (e.target.closest('a')) closeGenres(); } });
  bar.append(h('.bar-row', {},
    brand('#'),
    h('nav.bar-nav', {}, PAGES.map(([hash, label]) => pageLink(hash, t(label), hash === 'generi' && icon('down')))),
    h('form.search', { role: 'search', onsubmit: e => {
      e.preventDefault();
      const q = searchInput.value.trim();
      if (q) { searchInput.blur(); searchFor(q); }
    } }, icon('search'), searchInput),
    accountButton = iconButton(t('account'), 'user', e => openAccount(e.currentTarget)),
  ), h('.bar-genres', {}, h('.genres-box', {}, genresNav)));
  tabs.append(...PAGES.map(([hash, label, iconName]) => pageLink(hash, icon(iconName), t(label))));
  drawAvatar();
  const onScroll = () => document.body.classList.toggle('scrolled', scrollY > 20);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  fillGenres();
}

let accountButton;
function drawAvatar() {
  const name = getAvatar();
  accountButton.classList.toggle('with-avatar', Boolean(name));
  if (name) accountButton.replaceChildren(h('img.avatar', { src: avatarSrc(name), alt: '', width: 48, height: 48 }));
}

async function fillGenres() {
  try {
    const names = Object.entries(await genreNames()).sort((a, b) => a[1].localeCompare(b[1], getLang()));
    genresNav.replaceChildren(...names.map(([k, name]) => h('a', { href: `#genere/${k}`, 'data-genre': k }, name)));
    markGenre();
  } catch {
    genresNav.replaceChildren(message(t('page_error'), fillGenres, 'senza-connessione'));
  }
}

function markGenre() {
  for (const a of genresNav.querySelectorAll('[data-genre]')) {
    if (here() === `genere/${a.dataset.genre}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

let closeGenres = () => {};
function toggleGenres(opener) {
  if (bar.classList.contains('genres-open')) { closeGenres(); return; }
  closePreview();
  const setOpen = open => {
    bar.classList.toggle('genres-open', open);
    for (const b of document.querySelectorAll('[aria-controls="genres"]')) b.setAttribute('aria-expanded', String(open));
  };
  const outside = e => { if (!e.target.closest('.genres, [aria-controls="genres"]')) closeGenres(); };
  const escape = e => { if (e.key === 'Escape') { closeGenres(); opener.focus(); } };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', escape, true);
  closeGenres = () => {
    setOpen(false);
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', escape, true);
    closeGenres = () => {};
  };
  setOpen(true);
}

function markPage(page) {
  for (const a of document.querySelectorAll('[data-page]')) {
    if (a.dataset.page === page) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

// Si cerca con Invio. Mentre si scrive la pagina non cambia; svuotando il campo tornano le ricerche recenti.
function onSearch() {
  if (!searchInput.value.trim() && here().startsWith('cerca/')) location.hash = '#cerca';
}

// ── Menu fluttuanti ──

let closeFloat = () => {};
function openFloat(anchor, ...content) {
  closeFloat();
  const box = h('.float', {}, ...content);
  topLayer().append(box);
  const a = anchor.getBoundingClientRect(), b = box.getBoundingClientRect();
  const below = a.bottom + 8 + b.height < innerHeight;
  box.style.left = `${Math.max(12, Math.min(a.right - b.width, innerWidth - b.width - 12))}px`;
  box.style.top = `${below ? a.bottom + 8 : Math.max(12, a.top - b.height - 8)}px`;
  const outside = e => { if (!box.contains(e.target) && !anchor.contains(e.target)) closeFloat(); };
  const escape = e => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    closeFloat(); anchor.focus();
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', escape, true);
  closeFloat = () => {
    box.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', escape, true);
    closeFloat = () => {};
  };
  focusOn(box.querySelector('button, select, input'));
  return box;
}

const TMDB_LOGO = 'https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg';
function openAccount(anchor) {
  if (document.querySelector('.float')) { closeFloat(); return; }
  const select = h('select.select', { onchange: e => { setLang(e.target.value); location.reload(); } },
    Object.entries(LANGS).map(([code, name]) => h('option', { value: code, selected: code === getLang() }, name)));
  openFloat(anchor,
    h('p.float-title', {}, currentUser()),
    h('.avatars', { role: 'group', 'aria-label': t('avatar') }, AVATARS.map(name => h('button', {
      type: 'button', 'aria-label': t(`avatar_${name}`), 'aria-pressed': String(name === getAvatar()),
      onclick: e => {
        setAvatar(name); drawAvatar();
        for (const x of e.currentTarget.parentNode.children) x.setAttribute('aria-pressed', String(x === e.currentTarget));
      },
    }, h('img.avatar', { src: avatarSrc(name), alt: '', width: 56, height: 56 })))),
    h('label.field', {}, t('language'), select),
    button(t(isTV() ? 'tv_view_off' : 'tv_view'), { iconName: 'tv', onclick: () => { setTV(!isTV()); closeFloat(); anchor.focus(); } }),
    button(t('logout'), { onclick: logout }),
    // Logo e frase, in inglese, sono quelli chiesti dalle regole di TMDB.
    h('p.credit', { lang: 'en' }, h('img', { src: TMDB_LOGO, alt: 'TMDB', width: 92, height: 12, onerror: e => e.target.remove() }),
      'This product uses the TMDB API but is not endorsed or certified by TMDB.'));
}

// Scelta della lista, con spunta su quelle che contengono già il titolo.
function openPicker(anchor, title) {
  const item = { id: title.id, type: title.type, title: title.name, backdrop: image(title.backdrop, 'w780'), poster: image(title.poster, 'w342') };
  const toggle = list => {
    const added = toggleInList(list.id, item);
    toast(t(added ? 'added_to' : 'removed_from', { name: list.name }));
    draw();
  };
  const pick = h('.pick');
  const draw = () => pick.replaceChildren(...getLists().map(list =>
    h('button', { type: 'button', 'aria-pressed': String(inList(list, item.type, item.id)), onclick: () => toggle(list) },
      list.name, icon('check'))));
  const input = h('input.input', { placeholder: t('list_name'), 'aria-label': t('list_name'), maxlength: 60 });
  const form = h('form.pick-new', {
    onsubmit: e => {
      e.preventDefault();
      if (!input.value.trim()) { input.focus(); return; }
      toggle(createList(input.value));
      input.value = '';
    },
  }, input, h('button.round', { 'aria-label': t('create_list'), title: t('create_list') }, icon('plus')));
  draw();
  openFloat(anchor, h('p.float-title', {}, t('add_to_list')), pick, form);
}

// ── Righe ──

const card = x => posterCard(x, titleHref(x));

const rank = (x, i) => h('a.rank', { href: titleHref(x), 'aria-label': `${i + 1}. ${x.name}` },
  h('span.rank-number', { 'aria-hidden': 'true' }, String(i + 1)),
  h('span.poster-image', {}, cover(image(x.poster, 'w342'), x.name)));

// Le righe si caricano quando stanno per entrare nello schermo.
const onApproach = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    onApproach.unobserve(entry.target);
    entry.target.load();
  }
}, { rootMargin: '500px' });

// Un titolo già mostrato in una riga più in alto non si ripete sotto. Le classifiche restano intere.
const FEWEST = 8; // sotto questo numero si riempie coi doppioni, meglio di una riga quasi vuota
const newPage = () => ({ seen: new Set(), last: Promise.resolve() });
let shownAbove = newPage(); // null: la pagina non toglie i doppioni

const titleId = x => `${x.type}/${x.id}`;

function withoutRepeats(found, seen, whole) {
  const fresh = found.filter(x => !seen.has(titleId(x)));
  const kept = whole ? found : fresh.concat(found.filter(x => seen.has(titleId(x))).slice(0, Math.max(0, FEWEST - fresh.length)));
  kept.forEach(x => seen.add(titleId(x)));
  return kept;
}

function row(title, fetchTitles, draw = card) {
  const page = shownAbove;
  const body = h('div');
  const section = h('section.row', {}, h('h2', {}, title), body);
  section.load = async () => {
    body.replaceChildren(h('.track', { 'aria-hidden': 'true' }, Array.from({ length: 8 }, () =>
      (draw === rank ? h('span.rank', {}, h('span.poster-image.skeleton')) : h('span.card.skeleton')))));
    // Le risposte arrivano in ordine sparso: ogni riga aspetta quella sopra.
    const above = page && page.last;
    let done;
    if (page) page.last = new Promise(resolve => { done = resolve; });
    try {
      let found = await fetchTitles();
      if (page) {
        await above;
        // Troppo pochi titoli nuovi: i generi hanno anche una seconda pagina.
        const fresh = found.filter(x => !page.seen.has(titleId(x)));
        if (fetchTitles.more && fresh.length < FEWEST) found = found.concat(await fetchTitles.more().catch(() => []));
        found = withoutRepeats(found, page.seen, draw === rank);
      }
      if (!found.length) section.remove();
      else body.replaceChildren(rail(found.map(draw)));
    } catch {
      const again = message(t('row_error'), section.load, 'errore');
      again.style.margin = '0 var(--lato)';
      body.replaceChildren(again);
    }
    if (page) done();
  };
  onApproach.observe(section);
  return section;
}

const discover = (type, params) => {
  const page = n => titles(`/discover/${type}`, type, { ...params, page: n });
  return Object.assign(() => page(1), { more: () => page(2) });
};
const recent = type => {
  const date = type === 'tv' ? 'first_air_date' : 'primary_release_date';
  return { sort_by: `${date}.desc`, [`${date}.lte`]: today(), 'vote_count.gte': 20 };
};

const ROWS = {
  popular_movies: () => row(t('popular_movies'), () => titles('/movie/popular', 'movie')),
  popular_shows: () => row(t('popular_shows'), () => titles('/tv/popular', 'tv')),
  top_movies: () => row(t('top_movies'), () => titles('/movie/top_rated', 'movie')),
  top_shows: () => row(t('top_shows'), () => titles('/tv/top_rated', 'tv')),
  now_playing: () => row(t('now_playing'), () => titles('/movie/now_playing', 'movie', { region: getLang().slice(3) })),
  upcoming: () => row(t('upcoming'), () => titles('/movie/upcoming', 'movie', { region: getLang().slice(3) })),
  airing_today: () => row(t('airing_today'), () => titles('/tv/airing_today', 'tv')),
  on_air: () => row(t('on_air'), () => titles('/tv/on_the_air', 'tv')),
  recent_movies: () => row(t('recent_movies'), discover('movie', recent('movie'))),
  recent_shows: () => row(t('recent_shows'), discover('tv', recent('tv'))),
};

// Aggiunge in fondo una riga per ogni genere del tipo scelto.
async function appendGenreRows(type, keys) {
  const now = turn;
  const names = await genreNames().catch(() => null);
  if (!names || now !== turn) return;
  view.append(...keys.filter(k => GENRES[k][type]).map(k =>
    row(names[k], discover(type, { with_genres: GENRES[k][type], sort_by: 'popularity.desc' }))));
}

// ── Continua a guardare ──

const itemTitle = item => ({ id: item.id, type: item.type, name: item.title });

function savedCard(item, { href, video, notes = [], onRemove, removeLabel }) {
  const art = h('span.saved-art', {}, cover(resize(item.poster, 'w342'), item.title));
  // I titoli salvati dal vecchio sito non hanno la locandina: si chiede a TMDB.
  if (!item.poster) {
    titleDetails(item.type, item.id)
      .then(d => { if (d.poster_path) art.replaceChildren(picture(image(d.poster_path, 'w342'))); })
      .catch(() => {});
  }
  return h('.saved', {},
    h('a.saved-link', { href, 'aria-label': [item.title, ...notes].join(', ') },
      h('span.saved-image', {},
        art,
        video && video.ratio ? tail(video.ratio) : null,
        video && h('span.saved-play', {}, icon('play'))),
      notes.length > 0 && h('span.saved-notes', {}, notes.map(n => h('span', {}, n)))),
    iconButton(removeLabel, 'close', onRemove));
}

const sameItem = (a, b) => Boolean(a) && a.type === b.type && String(a.id) === String(b.id);

function continueRow() {
  const items = getHistory();
  if (!items.length) return null;
  return h('section.row', { id: 'continue' }, h('h2', {}, t('continue')), rail(items.map(item => {
    const video = playTarget(item.type, item.id);
    const left = item.type === 'tv' ? t('ep_short', video) : video.ratio ? t('stopped_at', { t: clock(video.t) }) : '';
    const right = video.ratio ? timeLeft(video) : item.next ? t('next_episode') : '';
    return savedCard(item, {
      href: watchUrl(item.type, item.id, video.s, video.e), video, notes: [left, right].filter(Boolean),
      removeLabel: `${t('remove_continue')}: ${item.title}`,
      onRemove: e => {
        const wasFirst = sameItem(getHistory()[0], item);
        dropFromHistory(item.type, item.id);
        syncSoon();
        // Sparisce solo la sua locandina: la pagina e la riga restano dove sono.
        const cell = e.currentTarget.closest('.saved'), beside = cell.nextElementSibling || cell.previousElementSibling;
        if (beside) { cell.remove(); beside.querySelector('a').focus({ preventScroll: true }); }
        else document.getElementById('continue').remove();
        if (wasFirst) refreshHero();
        toast(t('removed_continue', { name: item.title }), () => { putInHistory(item); syncSoon(); refreshTop(); });
      },
    });
  })));
}

// ── Apertura: l'ultimo titolo lasciato a metà, o il più visto del giorno ──

function heroFrame({ name, backdrop, text, actions, line }) {
  const heading = h('h1', {}, name);
  const pic = h('.hero-image', {}, picture(backdrop || EMPTY_BACKDROP, { loading: 'eager', fetchpriority: 'high' }));
  const el = h('section.hero', { id: 'hero' }, pic, heading, text, h('.actions', {}, actions), line);
  el.setLogo = logo => {
    if (!logo) return;
    const img = new Image();
    img.alt = name;
    img.onload = () => heading.replaceChildren(img);
    img.src = logo;
  };
  el.setBackdrop = src => { if (src) pic.replaceChildren(picture(src, { loading: 'eager' })); };
  return el;
}

function resumeHero(item) {
  const video = playTarget(item.type, item.id);
  const tv = item.type === 'tv';
  const what = tv ? t('ep_long', video) + (item.epname ? `: ${item.epname}` : '') : '';
  const label = video.resumeAt ? t('resume_from', { t: clock(video.resumeAt) }) : tv ? t('watch_ep', video) : t('watch');
  const el = heroFrame({
    name: item.title, backdrop: resize(item.backdrop, 'w1280'),
    text: what && h('p.hero-text', {}, what),
    actions: [
      button(label, { look: 'main', iconName: 'play', href: watchUrl(item.type, item.id, video.s, video.e) }),
      button(t('details'), { href: titleHref(itemTitle(item)) }),
    ],
    line: video.ratio ? h('.hero-line', {}, tail(video.ratio, { size: 'large', walk: true }),
      h('p', {}, timeLeft(video))) : null,
  });
  titleDetails(item.type, item.id).then(d => {
    el.setLogo(pickLogo(d.images));
    if (!item.backdrop) el.setBackdrop(image(d.backdrop_path, 'w1280'));
  }).catch(() => {});
  return el;
}

function trendingHero(x) {
  const el = heroFrame({
    name: x.name, backdrop: image(x.backdrop, 'w1280'),
    text: x.overview && h('p.hero-text.hero-overview', {}, x.overview),
    actions: [
      button(t('watch'), { look: 'main', iconName: 'play', href: watchUrl(x.type, x.id) }),
      button(t('details'), { href: titleHref(x) }),
    ],
  });
  titleDetails(x.type, x.id).then(d => el.setLogo(pickLogo(d.images))).catch(() => {});
  return el;
}

const trendingToday = () => titles('/trending/all/day');

// Ridisegna apertura e "Continua a guardare" senza toccare il resto della pagina.
// Cambia qualcosa in cima alla pagina senza spostare quello che si sta guardando.
function keepPlace(change) {
  const anchor = () => document.getElementById('continue') || (document.getElementById('hero') || {}).nextElementSibling;
  const mark = anchor(), before = mark && mark.getBoundingClientRect().top;
  const y = scrollY;
  view.style.overflowAnchor = 'none'; // la correzione la facciamo noi: Safari non ce l'ha
  change();
  const now = mark && mark.isConnected ? mark : anchor();
  if (y > 0 && mark && now) scrollBy({ top: now.getBoundingClientRect().top - before, behavior: 'instant' });
  requestAnimationFrame(() => requestAnimationFrame(() => { view.style.overflowAnchor = ''; }));
}

async function refreshHero() {
  if (!document.getElementById('hero')) return;
  const now = turn;
  const last = getHistory()[0];
  let fresh;
  if (last) fresh = resumeHero(last);
  else {
    const top = await trendingToday().catch(() => null);
    if (now !== turn) return;
    fresh = top && top.length ? trendingHero(top[0]) : h('section.page-head', { id: 'hero' }, message(t('page_error'), refreshTop, 'senza-connessione'));
  }
  keepPlace(() => document.getElementById('hero').replaceWith(fresh));
}

async function refreshTop() {
  if (!document.getElementById('hero')) return;
  const now = turn;
  await refreshHero();
  if (now !== turn) return;
  const old = document.getElementById('continue'), cont = continueRow();
  const at = old ? old.querySelector('.track').scrollLeft : 0;
  if (old && cont) old.replaceWith(cont);
  else if (cont) keepPlace(() => document.getElementById('hero').after(cont));
  else if (old) old.remove();
  if (cont) cont.querySelector('.track').scrollLeft = at;
}

// ── Pagine ──

let turn = 0; // cambia a ogni pagina: le risposte arrivate tardi si scartano

function show(page, name, ...content) {
  turn++;
  closeFloat(); closePreview(); closeGenres();
  markPage(page); markGenre();
  document.title = name ? `${name} – Kitteviv` : 'Kitteviv';
  view.replaceChildren(...content);
}
const head = text => h('header.page-head', {}, h('h1', {}, text));

function homePage() {
  shownAbove = newPage();
  show('', '', h('section.hero', { id: 'hero' }),
    row(t('top10'), async () => (await trendingToday()).slice(0, 10), rank),
    row(t('trending'), () => titles('/trending/all/week')),
    ROWS.popular_movies(), ROWS.popular_shows(), ROWS.now_playing(), ROWS.on_air(), ROWS.top_movies(), ROWS.top_shows());
  refreshTop();
  appendGenreRows('movie', ['action', 'comedy', 'animation', 'horror', 'romance', 'scifi', 'thriller', 'documentary', 'family', 'crime']);
}

function moviesPage() {
  shownAbove = newPage();
  show('film', t('movies'), head(t('movies')),
    ROWS.popular_movies(), ROWS.now_playing(), ROWS.top_movies(), ROWS.upcoming(), ROWS.recent_movies());
  appendGenreRows('movie', Object.keys(GENRES));
}

function showsPage() {
  shownAbove = newPage();
  show('serie', t('shows'), head(t('shows')),
    ROWS.popular_shows(), ROWS.on_air(), ROWS.top_shows(), ROWS.airing_today(), ROWS.recent_shows());
  appendGenreRows('tv', Object.keys(GENRES));
}

async function genrePage(key) {
  if (!GENRES[key]) { location.replace('#'); return; }
  const { movie, tv } = GENRES[key];
  const heading = h('h1');
  shownAbove = newPage();
  const rows = (type, id, popular, top, latest) => (id ? [
    row(t(popular), discover(type, { with_genres: id, sort_by: 'popularity.desc' })),
    row(t(top), discover(type, { with_genres: id, sort_by: 'vote_average.desc', 'vote_count.gte': 300 })),
    row(t(latest), discover(type, { with_genres: id, ...recent(type) })),
  ] : []);
  show('generi', t('genres'), h('header.page-head', {}, heading),
    ...rows('movie', movie, 'popular_movies', 'top_movies', 'recent_movies'),
    ...rows('tv', tv, 'popular_shows', 'top_shows', 'recent_shows'));
  const now = turn;
  const name = (await genreNames().catch(() => ({})))[key] || t('genres');
  if (now !== turn) return;
  heading.textContent = name;
  document.title = `${name} – Kitteviv`;
}

function listsPage() {
  const input = h('input.input', { placeholder: t('list_name'), 'aria-label': t('list_name'), maxlength: 60 });
  const form = h('form.new-list', {
    onsubmit: e => {
      e.preventDefault();
      if (!input.value.trim()) { input.focus(); return; }
      createList(input.value);
      listsPage();
    },
  }, input, h('button.btn.btn-main', {}, icon('plus'), t('create_list')));

  const undoable = (text, change) => {
    // La pagina si ridisegna, ma resta dov'era: anche ogni riga tiene il suo scorrimento.
    const redraw = () => {
      const tracks = () => [...view.querySelectorAll('.track')];
      const y = scrollY, at = tracks().map(x => x.scrollLeft);
      listsPage();
      tracks().forEach((x, i) => { x.scrollLeft = at[i] || 0; });
      scrollTo({ top: y, behavior: 'instant' });
    };
    const undo = change();
    redraw();
    toast(text, () => { undo(); redraw(); });
  };

  const lists = getLists();
  show('liste', t('my_lists'), head(t('my_lists')),
    h('.page-body', {}, form, !lists.length && message(t('no_lists'), null, 'lista-vuota')),
    ...lists.map(list => h('section.row', {},
      h('.row-head', {}, h('h2', {}, list.name),
        iconButton(`${t('delete_list')}: ${list.name}`, 'trash', () => undoable(t('list_deleted', { name: list.name }),
          () => deleteList(list.id)))),
      list.items.length ? rail(list.items.map(item => savedCard(item, {
        href: titleHref(itemTitle(item)),
        removeLabel: t('remove_from', { title: item.title, name: list.name }),
        onRemove: () => undoable(t('removed_from', { name: list.name }), () => removeFromList(list.id, item)),
      }))) : message(t('empty_list'), null, 'lista-vuota'))));
}

// ── Ricerca ──

let searchType = 'all'; // tutti, film o serie: resta scelto mentre si cambiano le parole
let results = null;     // il riquadro dei risultati, finché si resta nella ricerca

const searchFor = q => { addSearch(q); searchInput.value = q; location.hash = `#cerca/${encodeURIComponent(q)}`; };

function searchPage(query) {
  if (document.activeElement !== searchInput) searchInput.value = query;
  const heading = query ? t('results_for', { q: query }) : t('search_page');
  // Tra una ricerca e l'altra la pagina resta la stessa: i risultati cambiano quando i nuovi sono pronti.
  if (!results || !results.isConnected) {
    results = h('.search-results');
    show('cerca', heading, h('header.page-head', { 'aria-live': 'polite' }, h('h1', {}, heading)), h('.page-body.search-filter'), results);
  } else {
    turn++;
    closePreview();
    document.title = `${heading} – Kitteviv`;
    view.querySelector('h1').textContent = heading;
  }
  view.querySelector('.search-filter').replaceChildren(query ? typeFilter(query) : '');
  if (query) showResults(query);
  else showSearchStart();
}

const typeFilter = query => h('.chips', { role: 'group', 'aria-label': t('search_filter') },
  [['all', 'all_titles'], ['movie', 'movies'], ['tv', 'shows']].map(([type, label]) => h('button.chip', {
    type: 'button',
    'aria-pressed': String(searchType === type),
    onclick: () => { searchType = type; searchPage(query); view.querySelector('.search-filter [aria-pressed="true"]').focus(); },
  }, t(label))));

// Campo vuoto: le ultime ricerche e cosa si guarda in questi giorni.
function showSearchStart() {
  results.removeAttribute('aria-busy');
  const recentSearches = getSearches();
  shownAbove = newPage();
  results.replaceChildren(...[
    recentSearches.length && h('section.row.recent', {}, h('h2', {}, t('recent_searches')),
      h('ul.chips', {}, recentSearches.map(q => h('li.chip-pair', {},
        h('button.chip', { type: 'button', onclick: () => searchFor(q) }, icon('restart'), h('span', {}, q)),
        h('button.chip', { type: 'button', 'aria-label': t('remove_search', { q }), onclick: () => { dropSearch(q); showSearchStart(); } }, icon('close')))))),
    row(t('top10_shows'), async () => (await titles('/trending/tv/day', 'tv')).slice(0, 10), rank),
    row(t('top10_movies'), async () => (await titles('/trending/movie/day', 'movie')).slice(0, 10), rank),
    row(t('trending'), () => titles('/trending/all/week')),
  ].filter(Boolean));
}

async function showResults(query) {
  shownAbove = null;
  const now = turn, type = searchType, box = results;
  box.setAttribute('aria-busy', 'true');
  if (!box.querySelector('.grid')) {
    box.replaceChildren(h('.page-body', {}, h('.grid', { 'aria-hidden': 'true' }, Array.from({ length: 12 }, () => h('span.card.skeleton')))));
  }
  try {
    const personFound = searchPerson(query, type).catch(() => null);
    let used = query, notes = [];
    let found = await searchTitles(query, type);
    if (!found.items.length) found = (await searchWithYear(query, type)) || found;
    const person = await personFound;
    if (now !== turn) return;
    // Niente di noto: forse è scritto male.
    if (!person && found.votes < 100) {
      const better = await correct(query, type).catch(() => null);
      if (now !== turn) return;
      if (better && !found.items.length) {
        const fixed = await searchTitles(better, type);
        if (now !== turn) return;
        if (fixed.items.length) { found = fixed; used = better; notes = [h('p.search-note', {}, t('corrected', { q: query, better }))]; }
      } else if (better) {
        notes = [h('p.search-note', {}, t('did_you_mean'), ' ', h('button.link', { type: 'button', onclick: () => searchFor(better) }, better))];
      }
    }
    const top = found.items[0];
    const people = person && row(t('titles_with', { name: person.name }), async () => person.items);
    const list = found.items.length > 0 && resultList(found, used, type, now);
    // "nolan" cerca il regista, "matrix" il film: decide quanto sono noti i titoli trovati.
    const personFirst = person && !found.known;
    box.replaceChildren(...[
      notes.length && h('.page-body', {}, notes),
      personFirst && people, ...(list || []), !personFirst && people,
      found.named && found.votes >= 500 && !found.more && row(t('similar_to', { name: top.name }), () => titles(`/${top.type}/${top.id}/recommendations`, top.type)),
      !list && !people && h('.page-body', {}, message(t('no_results'), null, 'nessun-risultato')),
      !list && !people && row(t('trending'), () => titles('/trending/all/week')),
    ].filter(Boolean));
  } catch {
    if (now === turn) box.replaceChildren(h('.page-body', {}, message(t('page_error'), () => searchPage(query), 'senza-connessione')));
  }
  if (now === turn) box.removeAttribute('aria-busy');
}

// Con "Tutti": una riga di serie, una di film e sotto il resto. Prima la riga del titolo più forte.
function resultList(found, query, type, now) {
  if (type !== 'all') return [resultGrid(found, query, type, now)];
  const best = found.items[0].type;
  const rows = [best, best === 'tv' ? 'movie' : 'tv']
    .map(kind => ({ kind, items: found.items.filter(x => x.type === kind).slice(0, 10) }))
    .filter(r => r.items.length >= 3); // con meno di 3 titoli la riga sembra vuota: vanno nella griglia
  if (!rows.length) return [resultGrid(found, query, type, now)];
  const shown = rows.flatMap(r => r.items);
  const others = found.more || found.items.length > shown.length;
  return [
    ...rows.map(r => h('section.row', {}, h('h2', {}, t(r.kind === 'tv' ? 'shows' : 'movies')), rail(r.items.map(card)))),
    others && h('section.row', {}, h('h2', {}, t('other_results')), resultGrid(found, query, type, now, shown)),
  ];
}

// La griglia si allunga da sola quando si arriva in fondo. shown: titoli già nelle righe, da non ripetere.
function resultGrid(first, query, type, now, shown = []) {
  const seen = new Set(shown.map(x => `${x.type}${x.id}`));
  const fresh = items => items.filter(x => !seen.has(`${x.type}${x.id}`) && seen.add(`${x.type}${x.id}`)).map(card);
  const grid = h('.grid', {}, fresh(first.items));
  const body = h('.page-body', {}, grid);
  if (!first.more) return body;
  let page = 1;
  const end = h('.grid-end');
  end.load = async () => {
    end.replaceChildren();
    try {
      const next = await searchTitles(query, type, ++page);
      if (now !== turn) return;
      grid.append(...fresh(next.items));
      if (next.more) onApproach.observe(end);
      else end.remove();
    } catch {
      page--;
      if (now === turn) end.replaceChildren(message(t('row_error'), end.load, 'errore'));
    }
  };
  onApproach.observe(end);
  body.append(end);
  return body;
}

// ── Scheda del titolo ──

async function openTitle(type, id) {
  closeFloat(); closePreview(); closeGenres();
  const close = iconButton(t('close'), 'close', closeTitle);
  const body = h('.sheet-body');
  const media = h('.sheet-media.skeleton');
  sheet.replaceChildren(close, media, body);
  if (!sheet.open) { opener = document.activeElement; sheet.showModal(); }
  sheet.scrollTop = 0;
  const me = sheet.dataset.title = `${type}/${id}`;

  let d;
  try { d = await titleDetails(type, id); } catch {
    if (sheet.dataset.title === me) body.append(message(t('page_error'), () => openTitle(type, id), 'senza-connessione'));
    return;
  }
  if (sheet.dataset.title !== me || !sheet.open) return;

  const name = d.title || d.name;
  const title = { id, type, name, backdrop: d.backdrop_path, poster: d.poster_path };
  const logo = pickLogo(d.images);
  const trailer = pickTrailer(d.videos);
  const age = ageRating(d);
  document.title = `${name} – Kitteviv`;
  sheet.setAttribute('aria-label', name);

  media.classList.remove('skeleton');
  media.append(...[picture(image(d.backdrop_path, 'w1280') || EMPTY_BACKDROP, { loading: 'eager' }),
    h('.sheet-title', {}, h('h2', {}, logo ? h('img', { src: logo, alt: name }) : name))].filter(Boolean));

  const top = h('div');
  // Sulla TV la scheda ha anche i pulsanti che altrove stanno nella pagina del player.
  const forTV = v => {
    const seen = t(v.seen ? 'mark_unseen' : 'mark_seen');
    const act = change => e => {
      const at = [...top.querySelectorAll('.btn')].indexOf(e.currentTarget);
      change(); syncSoon(); refreshTop(); drawTop();
      const all = top.querySelectorAll('.btn');
      focusOn(all[Math.min(at, all.length - 1)]);
    };
    return [
      v.resumeAt ? button(t('restart'), { iconName: 'restart', href: `${watchUrl(type, id, v.s, v.e)}&t=0` }) : null,
      button(type === 'tv' ? `${seen}: ${t('ep_short', v)}` : seen, { iconName: v.seen ? 'close' : 'check', onclick: act(() => setSeen(type, id, v.s, v.e, !v.seen)) }),
      findInHistory(type, id) ? button(t('remove_continue'), { iconName: 'trash', onclick: act(() => { dropFromHistory(type, id); toast(t('removed_continue', { name })); }) }) : null,
    ];
  };
  const drawTop = () => {
    const v = playTarget(type, id);
    const tv = type === 'tv';
    const label = tv ? t(v.resumeAt ? 'resume_ep' : 'watch_ep', v)
      : v.resumeAt ? t('resume_from', { t: clock(v.resumeAt) }) : t('watch');
    top.replaceChildren(...[
      h('.actions', {},
        button(label, { look: 'main', iconName: 'play', href: watchUrl(type, id, v.s, v.e) }),
        isTV() && forTV(v),
        castButton(() => { const now = playTarget(type, id); return { type, id, s: now.s, e: now.e, d: (d.runtime || 0) * 60, name: tv ? `${name}, ${t('ep_short', now)}` : name }; }, drawTop),
        button(t('add_to_list'), { iconName: 'plus', onclick: e => openPicker(e.currentTarget, title) }),
        trailer && button(t('trailer'), { iconName: 'film', onclick: () => playTrailer(media, trailer) }),
        button(t(tv ? 'similar_shows' : 'similar_movies'), { iconName: 'grid', 'aria-haspopup': 'dialog', onclick: () => openSimilar(title) })),
      v.ratio ? h('.sheet-line', {}, tail(v.ratio, { size: 'medium' }), h('span', {}, timeLeft(v))) : null,
    ].filter(Boolean));
  };
  drawTop();

  body.append(top,
    h('.meta', {},
      d.vote_average ? h('span.meta-rating', {}, `★ ${d.vote_average.toFixed(1)}`) : null,
      h('span', {}, (d.release_date || d.first_air_date || '').slice(0, 4)),
      age && h('span.meta-age', {}, age),
      d.runtime ? h('span', {}, `${d.runtime} min`) : null,
      d.number_of_seasons ? h('span', {}, tn('seasons', d.number_of_seasons)) : null,
      h('span', {}, (d.genres || []).map(g => g.name).join(', '))),
    h('p.sheet-overview', {}, d.overview || t('no_overview')));
  // Con il telecomando si parte da "Guarda", non dalla X.
  if (isTV() && (document.activeElement === close || !sheet.contains(document.activeElement))) top.querySelector('.btn-main').focus({ preventScroll: true });
  if (type === 'tv') body.append(episodesBlock(d, id, drawTop));
}

// Titoli simili, in un secondo riquadro sopra la scheda. Sta prima della scheda nella pagina, così il telecomando
// e gli avvisi lo trovano per primo.
const similar = h('dialog.sheet.sheet-similar');
sheet.before(similar);
similar.addEventListener('click', e => { if (e.target === similar) similar.close(); });
similar.addEventListener('close', () => similar.replaceChildren());

async function openSimilar(title) {
  removeIn(sheet, '.sheet-media iframe'); // il trailer non deve continuare sotto
  const heading = t('similar_to', { name: title.name });
  const body = h('.sheet-body', {}, h('.grid', { 'aria-hidden': 'true' }, Array.from({ length: 12 }, () => h('span.card.skeleton'))));
  similar.setAttribute('aria-label', heading);
  similar.replaceChildren(iconButton(t('close'), 'close', () => similar.close()), h('h2', {}, heading), body);
  similar.showModal();
  similar.scrollTop = 0;
  // Il titolo scelto prende il posto di questo nella scheda: chiudendola si torna alla pagina, non indietro di uno.
  const pick = x => e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    similar.close();
    history.replaceState(null, '', titleHref(x));
    openTitle(x.type, x.id);
    if (!isTV()) sheet.querySelector('.round').focus({ preventScroll: true });
  };
  const load = async () => {
    try {
      const items = await similarTitles(title.type, title.id);
      if (!body.isConnected) return;
      body.replaceChildren(items.length ? h('.grid', {}, items.map(x => posterCard(x, titleHref(x), { onclick: pick(x) }))) : message(t('no_similar'), null, 'nessun-simile'));
      if (isTV()) focusOn(body.querySelector('a'));
    } catch { if (body.isConnected) body.replaceChildren(message(t('row_error'), load, 'errore')); }
  };
  load();
}

function playTrailer(media, key) {
  removeIn(media, 'iframe');
  media.append(h('iframe', {
    src: `https://www.youtube-nocookie.com/embed/${key}?autoplay=1&rel=0`, title: t('trailer'),
    allow: 'autoplay; fullscreen; encrypted-media', allowfullscreen: true,
  }));
  sheet.scrollTo({ top: 0, behavior: 'smooth' });
}

function episodesBlock(d, id, onChange) {
  const seasons = (d.seasons || []).filter(s => s.season_number > 0 && s.episode_count > 0);
  if (!seasons.length) return h('div');
  const started = playTarget('tv', id);
  let season = seasons.some(s => s.season_number === started.s) ? started.s : seasons[0].season_number;
  const list = h('ul.ep-list');

  const draw = async () => {
    const wanted = season;
    try {
      const episodes = await seasonEpisodes(id, wanted);
      if (wanted !== season) return;
      if (!episodes.length) { list.replaceChildren(h('li', {}, message(t('no_episodes'), null, 'nessun-episodio'))); return; }
      const current = findInHistory('tv', id);
      list.replaceChildren(...episodes.map(ep => {
        const video = getVideo('tv', id, wanted, ep.episode_number);
        return episodeRow(ep, {
          video, href: watchUrl('tv', id, wanted, ep.episode_number),
          current: Boolean(current) && current.season === wanted && current.episode === ep.episode_number,
          onSeen: () => { setSeen('tv', id, wanted, ep.episode_number, !video.seen); draw(); onChange(); },
        });
      }));
    } catch { list.replaceChildren(h('li', {}, message(t('row_error'), draw, 'errore'))); }
  };
  draw();

  const select = h('select.select', { 'aria-label': t('episodes'), onchange: e => { season = Number(e.target.value); draw(); } },
    seasons.map(s => h('option', { value: s.season_number, selected: s.season_number === season }, t('season_n', { n: s.season_number }))));
  return h('section', {}, h('.ep-head', {}, h('h3', {}, t('episodes')), select), list);
}

// Chiudere la scheda riporta alla pagina sotto, anche con il tasto Indietro.
let titleOpenedHere = false;
let opener = null; // da dove si è aperta la scheda: il focus ci torna alla chiusura
function focusOpener() {
  const back = opener; opener = null;
  const href = back && back.getAttribute && back.getAttribute('href');
  const el = back && back.isConnected ? back : href && view.querySelector(`a[href="${CSS.escape(href)}"]`);
  focusOn(el);
}
function closeTitle() {
  if (titleOpenedHere) history.back();
  else { history.replaceState(null, '', '#'); route(); }
}
sheet.addEventListener('cancel', e => { e.preventDefault(); if (!document.querySelector('.float')) closeTitle(); });
sheet.addEventListener('click', e => { if (e.target === sheet) closeTitle(); });

// ── Anteprima al passaggio del mouse ──

let preview = null, previewTimer;
function closePreview() {
  clearTimeout(previewTimer);
  if (preview) preview.remove();
  preview = null;
}

function openPreview(anchor, x) {
  closePreview();
  const a = anchor.getBoundingClientRect(), width = 348;
  const media = h('a.preview-media', { href: titleHref(x), tabindex: -1 }, picture(image(x.backdrop, 'w500') || EMPTY_BACKDROP));
  const v = playTarget(x.type, x.id);
  const el = preview = h('.preview', { onmouseleave: closePreview }, media,
    h('.preview-body', {}, h('h3', {}, x.name),
      h('.meta', {}, x.rating && h('span.meta-rating', {}, `★ ${x.rating}`), h('span', {}, x.year), h('span', {}, t(x.type === 'tv' ? 'show' : 'movie'))),
      h('.preview-actions', {},
        button(x.type === 'tv' && v.started ? t('resume_ep', v) : t('watch'), { look: 'main', iconName: 'play', href: watchUrl(x.type, x.id, v.s, v.e) }),
        iconButton(t('add_to_list'), 'plus', e => openPicker(e.currentTarget, x)),
        h('a.round', { href: titleHref(x), 'aria-label': t('details'), title: t('details') }, icon('down')))));
  document.body.append(el);
  const height = el.offsetHeight;
  el.style.left = `${Math.max(12, Math.min(a.left + a.width / 2 - width / 2, innerWidth - width - 12))}px`;
  el.style.top = `${Math.max(12, Math.min(a.top + a.height / 2 - height / 2, innerHeight - height - 12))}px`;

  titleDetails(x.type, x.id).then(d => {
    const key = pickTrailer(d.videos);
    if (key && preview === el) {
      media.append(h('iframe', {
        src: `https://www.youtube-nocookie.com/embed/${key}?autoplay=1&mute=1&controls=0&playsinline=1&loop=1&playlist=${key}`,
        title: t('trailer'), tabindex: -1, allow: 'autoplay; encrypted-media',
      }));
    }
  }).catch(() => {});
}

if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
  view.addEventListener('mouseover', e => {
    const el = e.target.closest('a.card');
    clearTimeout(previewTimer);
    if (el) previewTimer = setTimeout(() => openPreview(el, JSON.parse(el.dataset.title)), 600);
  });
  view.addEventListener('mouseleave', () => clearTimeout(previewTimer));
  addEventListener('scroll', closePreview, { passive: true });
}

// ── Indirizzi ──

let shown = null; // la pagina sotto la scheda
function route() {
  similar.close();
  const hash = here();
  if (isTitle(hash)) {
    titleOpenedHere = shown !== null;
    if (shown === null) { shown = ''; homePage(); }
    const [, type, id] = hash.split('/');
    if (['tv', 'movie'].includes(type) && /^\d+$/.test(id)) openTitle(type, id);
    else closeTitle();
    return;
  }
  if (sheet.open) {
    sheet.close();
    sheet.replaceChildren(); // ferma il trailer
    delete sheet.dataset.title;
    if (hash === shown) {
      if (hash === 'liste') { listsPage(); focusOpener(); } else refreshTop().then(focusOpener);
      return;
    }
  }
  const [page, ...rest] = hash.split('/');
  const arg = rest.join('/');
  shown = hash;
  if (page !== 'cerca' && searchInput.value) searchInput.value = '';
  if (page === 'film') moviesPage();
  else if (page === 'serie') showsPage();
  else if (page === 'genere') genrePage(arg);
  else if (page === 'liste') listsPage();
  else if (page === 'cerca') searchPage(arg);
  else homePage();
  if (document.activeElement !== searchInput) view.focus({ preventScroll: true });
  scrollTo(0, 0);
}

async function refreshFromCloud() {
  const [progress, lists] = await Promise.all([sync(), syncLists()]);
  if (progress && shown === '') refreshTop();
  if (lists && shown === 'liste') listsPage();
}

document.documentElement.lang = getLang().slice(0, 2);
buildBars();
route();
refreshFromCloud();
listenForCast();
if (!isTV()) showNews(); // sulla TV "Guarda insieme" non c'è
addEventListener('hashchange', route);
// Tornando dal player con "Indietro" la pagina può essere quella di prima: i progressi vanno riletti.
addEventListener('pageshow', e => { if (e.persisted) { refreshTop(); refreshFromCloud(); } });
