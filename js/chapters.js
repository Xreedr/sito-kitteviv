// I capitoli del video: riassunto, sigla e titoli di coda da TheIntroDB (theintrodb.org), il resto si ricava.
// I tempi li segnano le persone: a volte mancano, e con un'altra versione del video possono sbagliare di poco.
const API = 'https://api.theintrodb.org/v4/media';
const SHORT = 5;       // un pezzo più corto non è un capitolo: si unisce a quello dopo
const AFTER = 20;      // sotto, dopo i titoli di coda non c'è una scena ma solo la fine del file
const asked = new Map();

// Da { intro: [{ start_ms, end_ms }], … } a [{ name, from, to }], che coprono tutto il video. Senza dati: [].
export function chapters(data, d) {
  if (!data || !(d > 0)) return [];
  const known = [];
  ['recap', 'intro', 'credits'].forEach(name => (data[name] || []).forEach(x => {
    const from = (x.start_ms || 0) / 1000, to = x.end_ms == null ? d : Math.min(d, x.end_ms / 1000);
    const late = from > d / 2; // tra i dati ci sono titoli di coda segnati all'inizio
    if (to - from >= SHORT && late === (name === 'credits')) known.push({ name, from, to });
  }));
  known.sort((a, b) => a.from - b.from);
  const all = [];
  let at = 0, main = false;
  const add = (name, from, to) => { all.push({ name, from, to }); at = to; };
  known.forEach(x => {
    if (x.from < at) return; // segnato due volte
    if (x.from - at < SHORT) { add(x.name, at, x.to); return; }
    const opening = !main && x.name !== 'credits';
    if (!opening) main = true;
    add(opening ? 'opening' : 'main', at, x.from);
    add(x.name, x.from, x.to);
  });
  if (!all.length) return [];
  const last = all[all.length - 1];
  if (d - at < (last.name === 'credits' ? AFTER : SHORT)) last.to = d;
  else add(last.name === 'credits' ? 'after' : 'main', at, d);
  return all;
}

export const chapterAt = (list, t) => list.find(x => t < x.to) || list[list.length - 1];

// Se il servizio non risponde o non conosce il titolo, il video resta senza capitoli.
export function loadChapters(type, id, s, e) {
  const url = `${API}?tmdb_id=${id}${type === 'tv' ? `&season=${s}&episode=${e}` : ''}`;
  if (!asked.has(url)) {
    asked.set(url, fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => { asked.delete(url); return null; }));
  }
  return asked.get(url);
}
