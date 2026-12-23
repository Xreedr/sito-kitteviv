// Ricerca: TMDB trova solo le parole scritte giuste. Qui si aggiungono l'ordine per notorietà,
// la correzione degli errori di battitura, l'anno ("dune 2021") e le persone.
import { tmdb, toTitle } from './tmdb.js';

// "Amélie: 2" → "amelie 2"
const plain = text => (text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const PAGES = 3; // pagine di TMDB in ogni pagina di risultati

const typeOf = (x, type) => (type === 'all' ? x.media_type : type);
const isTitle = (x, type) => typeOf(x, type) !== 'person' && (x.poster_path || x.backdrop_path);

// Conta soprattutto quanto un titolo è seguito adesso, poi quanti l'hanno votato. Chiamarsi proprio
// come la ricerca aiuta, ma non basta: con "master" MasterChef viene prima del film "Master".
function nameMatch(x, q) {
  const names = [x.title, x.name, x.original_title, x.original_name].map(plain);
  return names.includes(q) ? 1 : names.some(n => n.startsWith(q)) ? 0.5 : 0;
}
const hasWords = (x, q) => [x.title, x.name, x.original_title, x.original_name].some(n => ` ${plain(n)}`.includes(` ${q}`));
function score(x, q) {
  return nameMatch(x, q) + 2 * Math.log10(1 + (x.popularity || 0)) + Math.log10(1 + (x.vote_count || 0));
}

// Una pagina di risultati, già ordinata. votes: quanto è noto il titolo più conosciuto.
// named: il primo risultato si chiama proprio come la ricerca.
// known: almeno un titolo noto contiene le parole cercate.
export async function searchTitles(query, type, page = 1) {
  const path = type === 'all' ? '/search/multi' : `/search/${type}`;
  const q = plain(query);
  // TMDB non mette prima i titoli popolari: se ne leggono tre pagine alla volta e si riordinano.
  const start = (page - 1) * PAGES + 1;
  const data = await tmdb(path, { query, page: start });
  const total = data.total_pages || 0;
  const rest = Array.from({ length: PAGES - 1 }, (_, i) => start + 1 + i).filter(p => p <= total);
  const [pages, longer] = await Promise.all([
    Promise.all(rest.map(p => tmdb(path, { query, page: p }).then(d => d.results || [], () => []))),
    page === 1 && data.results && data.results.length ? longerWords(path, q) : [],
  ]);
  const seen = new Set();
  const found = [...(data.results || []), ...pages.flat(), ...longer]
    .filter(x => isTitle(x, type) && !seen.has(`${typeOf(x, type)}${x.id}`) && seen.add(`${typeOf(x, type)}${x.id}`))
    .sort((a, b) => score(b, q) - score(a, q));
  return {
    items: found.map(x => toTitle(x, typeOf(x, type))),
    votes: Math.max(0, ...found.map(x => x.vote_count || 0)),
    named: !!found[0] && nameMatch(found[0], q) > 0,
    known: found.some(x => x.vote_count >= 300 && hasWords(x, q)),
    more: start + PAGES - 1 < total,
  };
}

// Se la parola esiste, TMDB non cerca quelle più lunghe: "master" non trova MasterChef, "masterc" sì.
// Si prova quindi ogni lettera dopo l'ultima parola e si tengono solo i titoli che la contengono davvero.
// Le risposte che tardano si saltano: meglio qualche titolo in meno che aspettare.
const PATIENCE = 700; // ms
async function longerWords(path, q) {
  const word = q.split(' ').pop();
  if (word.length < 4 || !/^[a-z]+$/.test(word)) return [];
  const late = new Promise(done => setTimeout(done, PATIENCE, []));
  const found = await Promise.all([...'abcdefghijklmnopqrstuvwxyz'].map(letter =>
    Promise.race([late, tmdb(path, { query: q + letter }).then(d => d.results || [], () => [])])));
  return found.flat().filter(x => hasWords(x, q));
}

// "dune 2021": TMDB non trova niente se l'anno sta insieme al titolo.
export async function searchWithYear(query, type) {
  const [, name, year] = query.match(/^(.+?)\s+\(?((?:19|20)\d\d)\)?$/) || [];
  if (!name) return null;
  const found = await searchTitles(name, type);
  const items = found.items.filter(x => x.year === year);
  return items.length ? { ...found, items, more: false } : null;
}

// ── Errori di battitura ──

// Quante lettere cambiare per passare da a a b (anche due vicine scambiate). Si ferma oltre max.
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [], last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const line = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      line[j] = Math.min(last[j] + 1, line[j - 1] + 1, last[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) line[j] = Math.min(line[j], before[j - 2] + 1);
    }
    if (Math.min(...line) > max) return max + 1;
    before = last; last = line;
  }
  return last[b.length];
}

// I 400 titoli più votati: si scaricano solo la prima volta che una ricerca non trova niente di noto.
let famous;
function famousTitles() {
  if (!famous) famous = Promise.all(['movie', 'tv'].flatMap(type => Array.from({ length: 10 }, (_, i) =>
    tmdb(`/discover/${type}`, { sort_by: 'vote_count.desc', page: i + 1 })
      .then(d => d.results.map(x => ({ ...x, media_type: type })), () => []))))
    .then(pages => {
      const all = pages.flat();
      if (!all.length) famous = undefined; // rete assente: si riprova alla prossima
      return all.sort((a, b) => b.vote_count - a.vote_count);
    });
  return famous;
}

// "braking bad" → "Breaking Bad", "avengrs" → "Avengers". null se niente somiglia abbastanza.
export async function correct(query, type) {
  const q = plain(query);
  const max = Math.min(3, Math.floor(q.length / 4));
  if (!max) return null;
  const words = q.split(' ').length;
  let best = null;
  for (const x of await famousTitles()) {
    if (type !== 'all' && x.media_type !== type) continue;
    for (const name of new Set([x.title || x.name, x.original_title || x.original_name])) {
      const parts = (name || '').split(/\s+/).filter(plain);
      // Conta l'inizio del titolo lungo quanto la ricerca: chi scrive "avengrs" non ha finito "Avengers: Endgame".
      for (const n of new Set([words, words + 1, parts.length])) {
        if (n > parts.length) continue;
        const text = parts.slice(0, n).join(' ').replace(/[\s:,\-–]+$/, '');
        const d = distance(q, plain(text), best ? best.d - 1 : max);
        if (d > 0 && d < (best ? best.d : max + 1)) best = { text, d };
      }
    }
  }
  return best ? best.text : null;
}

// ── Persone ──

// L'attore o il regista cercato, con i suoi titoli più noti. null se il nome non corrisponde.
export async function searchPerson(query, type) {
  const q = plain(query).split(' ');
  if (q.join('').length < 4) return null;
  // "di caprio" e "dicaprio" sono la stessa persona.
  const joined = q.join('');
  const [{ results: found = [] }, { results: alike = [] }] = await Promise.all([
    tmdb('/search/person', { query }), q.length > 1 ? tmdb('/search/person', { query: joined }) : {}]);
  const person = [...found, ...alike].filter(p => {
    const name = plain(p.name).split(' ');
    return q.every(w => name.includes(w)) || name.includes(joined);
  }).sort((a, b) => (b.popularity || 0) - (a.popularity || 0))[0]; // tra gli omonimi, il più noto
  if (!person) return null;
  const credits = await tmdb(`/person/${person.id}/combined_credits`);
  const seen = new Set();
  const items = [
    // Le ospitate nei talk show e nei telegiornali non sono i suoi titoli.
    ...credits.cast.filter(x => !/\b(self|himself|herself|se stess[oa])\b/i.test(x.character || '')
      && !(x.genre_ids || []).some(g => g === 10767 || g === 10763)),
    ...credits.crew.filter(x => x.job === 'Director' || x.job === 'Creator'),
  ].filter(x => {
    const k = `${x.media_type}${x.id}`;
    if (seen.has(k) || !x.poster_path || x.vote_count < 100 || (type !== 'all' && x.media_type !== type)) return false;
    return seen.add(k);
  }).sort((a, b) => b.vote_count - a.vote_count).slice(0, 30);
  return items.length >= 3 ? { name: person.name, items: items.map(x => toTitle(x)) } : null;
}
