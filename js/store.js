// Progressi, cronologia e liste: prima nel browser, poi su Firestore.
//
// history   [{ id, type, title, backdrop, season, episode, epname, ts, rev }]  a che titolo/episodio sei
// progress  { tv_1396_s1_e3: { t, d, at, seen } }   secondi visti, durata, quando, già visto
// removed   { tv_1396: quando }                     titoli tolti da "Continua a guardare"
// watched   { tv_1396_s1_e3: true }                 vecchio formato, solo lettura
import { currentUser } from './session.js';
import { load, save, update } from './cloud.js';

const MAX_HISTORY = 40;
const MAX_PROGRESS = 3000; // circa 200 KB: un documento di Firestore ne contiene 1000

const key = name => `ms_${currentUser()}_${name}`;
// Il valore, o quello di riserva se manca. (I browser delle TV non conoscono ??)
const or = (value, fallback) => (value == null ? fallback : value);
const parse = (text, fallback) => { try { return or(JSON.parse(text), fallback); } catch { return fallback; } };
function read(name, fallback) {
  try { return parse(localStorage.getItem(key(name)), fallback); } catch { return fallback; }
}
function write(name, value) {
  try { localStorage.setItem(key(name), JSON.stringify(value)); } catch { /* spazio esaurito o bloccato */ }
}

export const titleKey = (type, id) => `${type}_${id}`;
export const videoKey = (type, id, s, e) => (type === 'tv' ? `tv_${id}_s${s}_e${e}` : `movie_${id}`);

// ── Regole ──

// I titoli di coda contano come "finito": ultimo 5%, tra 45 secondi e 5 minuti.
export function isFinished(t, d) {
  return d > 0 && d - t <= Math.min(300, Math.max(45, d * 0.05));
}

// Da dove ripartire: 3 secondi prima, per riprendere il filo. 0 = dall'inizio.
export function resumePoint({ t = 0, d = 0 } = {}) {
  return t < 20 || isFinished(t, d) ? 0 : Math.floor(t - 3);
}

// ── Progressi dei singoli video ──

export function getVideo(type, id, s, e) {
  const k = videoKey(type, id, s, e);
  const p = read('progress', {})[k] || {};
  const t = p.t || 0, d = p.d || 0;
  const finished = isFinished(t, d);
  return {
    t, d, finished,
    seen: or(p.seen, Boolean(read('watched', {})[k])),
    resumeAt: resumePoint(p),
    ratio: d > 0 && resumePoint(p) ? Math.min(1, t / d) : 0, // la riga c'è solo se c'è un punto da cui ripartire
  };
}

export function saveVideo(type, id, s, e, t, d) {
  const all = read('progress', {});
  const k = videoKey(type, id, s, e);
  const seen = or((all[k] || {}).seen, read('watched', {})[k]);
  all[k] = { t: Math.round(t), d: Math.round(d), at: Date.now() };
  if (isFinished(t, d)) all[k].seen = true;
  else if (seen != null) all[k].seen = seen; // anche false: vale più del vecchio formato
  write('progress', all);
}

export function setSeen(type, id, s, e, seen) {
  const all = read('progress', {});
  const k = videoKey(type, id, s, e);
  all[k] = { t: 0, d: (all[k] || {}).d || 0, at: Date.now(), seen };
  write('progress', all);
  syncSoon();
}

// ── Continua a guardare ──

const stamp = item => item.rev || item.ts || 0;
const sameTitle = (type, id) => item => item.type === type && String(item.id) === String(id);

export const getHistory = () => read('history', []);
export const findInHistory = (type, id) => getHistory().find(sameTitle(type, id));

export function putInHistory(item) {
  const now = Date.now();
  const rest = getHistory().filter(x => !sameTitle(item.type, item.id)(x));
  write('history', [{ ts: now, ...item, id: String(item.id), rev: now }, ...rest]
    .sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, MAX_HISTORY));
}

export function dropFromHistory(type, id) {
  write('removed', { ...read('removed', {}), [titleKey(type, id)]: Date.now() });
  write('history', getHistory().filter(x => !sameTitle(type, id)(x)));
}

// Cosa parte premendo play su un titolo: l'episodio a cui sei arrivato, o il primo.
export function playTarget(type, id) {
  if (type === 'movie') return getVideo(type, id);
  const item = findInHistory(type, id);
  const { season, episode } = item || {};
  const s = season || 1, e = episode || 1;
  return { s, e, started: Boolean(item), ...getVideo(type, id, s, e) };
}

export const watchUrl = (type, id, s, e) =>
  `watch.html?type=${type}&id=${id}` + (type === 'tv' ? `&s=${s || 1}&e=${e || 1}` : '');

// ── Sincronizzazione tra dispositivi: vince sempre il dato più recente ──

export function merge(a, b) {
  const removed = { ...a.removed };
  for (const [k, at] of Object.entries(b.removed)) removed[k] = Math.max(at, removed[k] || 0);

  const titles = new Map();
  for (const item of [...a.history, ...b.history]) {
    const k = titleKey(item.type, item.id);
    if (stamp(item) <= (removed[k] || 0)) continue;
    if (!titles.has(k) || stamp(item) > stamp(titles.get(k))) titles.set(k, item);
  }

  const progress = { ...a.progress };
  for (const [k, p] of Object.entries(b.progress)) {
    if (!progress[k] || (p.at || 0) > (progress[k].at || 0)) progress[k] = p;
  }

  return {
    removed,
    history: [...titles.values()].sort((x, y) => (y.ts || 0) - (x.ts || 0)).slice(0, MAX_HISTORY),
    progress: Object.fromEntries(Object.entries(progress)
      .sort(([, x], [, y]) => (y.at || 0) - (x.at || 0)).slice(0, MAX_PROGRESS)),
  };
}

const localState = () => ({ history: getHistory(), progress: read('progress', {}), removed: read('removed', {}) });
const canonical = state => JSON.stringify([
  state.history.map(x => [titleKey(x.type, x.id), stamp(x)]).sort(),
  Object.entries(state.progress).map(([k, p]) => [k, p.at]).sort(),
  Object.entries(state.removed).sort(),
]);

let running = null, again = false;

// Legge il cloud, unisce e riscrive solo se serve. Dice se nel browser è cambiato qualcosa.
export function sync() {
  if (running) { again = true; return running; }
  running = (async () => {
    try {
      const doc = await load('history', currentUser()) || {};
      const remote = {
        history: parse(doc.items, []), progress: parse(doc.progress, {}), removed: parse(doc.removed, {}),
      };
      const before = localState();
      const merged = merge(before, remote);
      const changed = canonical(merged) !== canonical(before);
      if (changed) for (const name of ['history', 'progress', 'removed']) write(name, merged[name]);
      if (canonical(merged) !== canonical(remote)) {
        await save('history', currentUser(), {
          items: JSON.stringify(merged.history),
          progress: JSON.stringify(merged.progress),
          removed: JSON.stringify(merged.removed),
        });
      }
      return changed;
    } catch (error) {
      console.warn('Sincronizzazione non riuscita, i dati restano su questo dispositivo:', error);
      return false;
    } finally {
      running = null;
      if (again) { again = false; syncSoon(); }
    }
  })();
  return running;
}

let timer = null, due = Infinity;
// Più richieste vicine diventano una sola: vale la scadenza più prossima.
export function syncSoon(delay = 1200) {
  const at = Date.now() + delay;
  if (at >= due) return;
  clearTimeout(timer);
  due = at;
  timer = setTimeout(() => { due = Infinity; sync(); }, delay);
}

// ── Liste ──

// Al cloud si mandano le singole modifiche, mai tutte le liste: così non si cancellano quelle fatte altrove.
// Restano in "playlists_todo" finché non sono arrivate, anche senza rete. Una modifica è:
//   { list, at }           aggiunge la lista in posizione at
//   { id }                 elimina la lista
//   { id, item, put, at }  mette il titolo nella lista (put) o lo toglie

export const getLists = () => read('playlists', []);
const insert = (all, at, x) => [...all.slice(0, at || 0), x, ...all.slice(at || 0)];

function applyChange(lists, { id, list, item, put, at }) {
  if (list) return lists.some(x => x.id === list.id) ? lists : insert(lists, at, list);
  if (!item) return lists.filter(x => x.id !== id);
  return lists.map(x => {
    if (x.id !== id) return x;
    const rest = x.items.filter(y => !sameTitle(item.type, item.id)(y));
    return { ...x, items: put ? insert(rest, at, item) : rest };
  });
}

function changeLists(change) {
  const one = { ...change, key: `${Date.now()}_${Math.random()}` };
  write('playlists_todo', [...read('playlists_todo', []), one]);
  write('playlists', applyChange(getLists(), one));
  syncLists();
}

// Una alla volta, in ordine. Dice se nel browser è cambiato qualcosa.
let lastSync = Promise.resolve();
export const syncLists = () => (lastSync = lastSync.then(sendChanges));

async function sendChanges() {
  try {
    const user = currentUser(), sent = read('playlists_todo', []);
    const oldAt = read('playlists_at', 0); // la versione precedente del sito segnava qui le liste non ancora inviate
    let lists;
    const combine = doc => {
      const mine = !doc || !doc.items || oldAt > (doc.at || 0); // senza items c'è solo la richiesta per la TV
      lists = sent.reduce(applyChange, mine ? getLists() : parse(doc.items, []));
      return { ...doc, items: JSON.stringify(lists), at: Date.now() };
    };
    const doc = await load('playlists', user);
    if (sent.length || oldAt > ((doc || {}).at || 0)) await update('playlists', user, combine);
    else combine(doc);
    if (currentUser() !== user) return false;

    const left = read('playlists_todo', []).filter(x => !sent.some(y => y.key === x.key));
    const now = left.reduce(applyChange, lists);
    const changed = JSON.stringify(now) !== JSON.stringify(getLists());
    write('playlists', now);
    write('playlists_todo', left);
    write('playlists_at', 0);
    return changed;
  } catch (error) {
    console.warn('Liste non sincronizzate, le modifiche restano su questo dispositivo:', error);
    return false;
  }
}

export const inList = (list, type, id) => list.items.some(sameTitle(type, id));

export function createList(name) {
  const list = { id: 'pl_' + Date.now(), name: name.trim(), items: [], createdAt: Date.now() };
  changeLists({ list });
  return list;
}

// Queste due restituiscono come annullare.
export function deleteList(id) {
  const lists = getLists(), at = lists.findIndex(x => x.id === id);
  changeLists({ id });
  return () => changeLists({ list: lists[at], at });
}
export function removeFromList(id, { type, id: titleId }) {
  const { items } = getLists().find(x => x.id === id), at = items.findIndex(sameTitle(type, titleId));
  changeLists({ id, item: { type, id: titleId } });
  return () => changeLists({ id, item: items[at], put: true, at });
}

export function toggleInList(id, item) {
  const list = getLists().find(x => x.id === id);
  if (!list) return false;
  const present = inList(list, item.type, item.id);
  if (present) removeFromList(id, item);
  else changeLists({ id, item: { ...item, addedAt: Date.now() }, put: true });
  return !present;
}

// ── Ricerche recenti: solo su questo dispositivo ──
const MAX_SEARCHES = 8;
export const getSearches = () => read('searches', []);
export const dropSearch = q => write('searches', getSearches().filter(x => x.toLowerCase() !== q.toLowerCase()));
export function addSearch(text) {
  const q = text.trim();
  if (q.length < 2) return;
  dropSearch(q);
  write('searches', [q, ...getSearches()].slice(0, MAX_SEARCHES));
}
