// Dati e immagini da themoviedb.org
import { getLang } from './i18n.js';

const KEY = '4eaa52ceb26014f8904f49797e999525';
const API = 'https://api.themoviedb.org/3';

const cache = new Map();
export function tmdb(path, params = {}) {
  const url = new URL(API + path);
  url.search = new URLSearchParams({ api_key: KEY, language: getLang(), ...params });
  const k = url.href;
  if (!cache.has(k)) {
    cache.set(k, fetch(k).then(r => {
      if (!r.ok) throw new Error(`TMDB ${r.status}`);
      return r.json();
    }).catch(error => { cache.delete(k); throw error; }));
  }
  return cache.get(k);
}

export const image = (path, size) => (path ? `https://image.tmdb.org/t/p/${size}${path}` : '');
export const resize = (url, size) => (url || '').replace(/\/t\/p\/\w+\//, `/t/p/${size}/`);

// Film e serie hanno campi diversi: qui diventano uguali.
export function toTitle(raw, type) {
  return {
    id: raw.id,
    type: type || raw.media_type || 'movie',
    name: raw.title || raw.name || '',
    year: (raw.release_date || raw.first_air_date || '').slice(0, 4),
    rating: raw.vote_average ? raw.vote_average.toFixed(1) : '',
    overview: raw.overview || '',
    backdrop: raw.backdrop_path || '',
    poster: raw.poster_path || '',
  };
}

export async function titles(path, type, params) {
  const data = await tmdb(path, params);
  return (data.results || [])
    .filter(x => (type || x.media_type) !== 'person' && (x.backdrop_path || x.poster_path))
    .map(x => toTitle(x, type));
}

// Titoli simili: prima quelli consigliati a chi ha visto questo, poi quelli dello stesso genere se sono pochi.
export async function similarTitles(type, id) {
  const found = await titles(`/${type}/${id}/recommendations`, type);
  if (found.length < 8) found.push(...await titles(`/${type}/${id}/similar`, type).catch(() => []));
  const seen = new Set([String(id)]);
  return found.filter(x => !seen.has(String(x.id)) && seen.add(String(x.id)));
}

const lang2 = () => getLang().slice(0, 2);
const imageLangs = () => ({ include_image_language: `${lang2()},en,null` });

export const titleDetails = (type, id) => tmdb(`/${type}/${id}`, {
  append_to_response: `images,videos,${type === 'tv' ? 'content_ratings' : 'release_dates'}`,
  include_video_language: `${lang2()},en`, ...imageLangs(),
});

// Il logo del titolo: prima nella lingua scelta, poi in inglese, poi senza lingua.
export function pickLogo(images, size = 'w500') {
  const wanted = [lang2(), 'en', null];
  const rank = logo => wanted.indexOf(logo.iso_639_1 || null);
  const logos = ((images || {}).logos || []).filter(l => l.file_path && rank(l) >= 0);
  logos.sort((a, b) => rank(a) - rank(b) || b.vote_average - a.vote_average);
  return logos[0] ? image(logos[0].file_path, size) : '';
}

export function pickTrailer(videos) {
  const all = ((videos || {}).results || []).filter(v => v.site === 'YouTube' && v.type === 'Trailer');
  return (all.find(v => v.iso_639_1 === lang2()) || all[0] || {}).key || '';
}

export function ageRating(details) {
  const all = (details.content_ratings || {}).results
    || ((details.release_dates || {}).results || []).map(r => ({
      iso_3166_1: r.iso_3166_1, rating: (r.release_dates.find(x => x.certification) || {}).certification,
    }));
  const found = code => (all.find(r => r.iso_3166_1 === code && r.rating) || {}).rating;
  return found(getLang().slice(3)) || found('US') || '';
}

export const seasonEpisodes = async (id, season) => (await tmdb(`/tv/${id}/season/${season}`)).episodes || [];

export const today = () => {
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
// Senza data si presume uscito: meglio un episodio in più che uno nascosto.
export const isOut = episode => !episode.air_date || episode.air_date <= today();
export const airDate = episode => new Date(`${episode.air_date}T12:00`)
  .toLocaleDateString(getLang(), { day: 'numeric', month: 'long' });

// L'episodio dopo questo, anche nella stagione seguente. null se non c'è o non è ancora uscito.
export async function nextEpisode(id, seasons, s, e) {
  const same = (await seasonEpisodes(id, s)).find(x => x.episode_number > e);
  if (same) return isOut(same) ? { s, e: same.episode_number, name: same.name } : null;
  const after = seasons.filter(x => x.season_number > s).sort((a, b) => a.season_number - b.season_number)[0];
  if (!after) return null;
  const first = (await seasonEpisodes(id, after.season_number))[0];
  return first && isOut(first) ? { s: after.season_number, e: first.episode_number, name: first.name } : null;
}

// ── Generi: gli id di film e serie sono diversi ──
export const GENRES = {
  action: { movie: 28, tv: 10759 }, adventure: { movie: 12 }, animation: { movie: 16, tv: 16 },
  comedy: { movie: 35, tv: 35 }, crime: { movie: 80, tv: 80 }, documentary: { movie: 99, tv: 99 },
  drama: { movie: 18, tv: 18 }, family: { movie: 10751, tv: 10751 }, fantasy: { movie: 14 },
  history: { movie: 36 }, horror: { movie: 27 }, kids: { tv: 10762 }, music: { movie: 10402 },
  mystery: { movie: 9648, tv: 9648 }, news: { tv: 10763 }, reality: { tv: 10764 }, romance: { movie: 10749 },
  scifi: { movie: 878, tv: 10765 }, soap: { tv: 10766 }, thriller: { movie: 53 },
  tvmovie: { movie: 10770 }, war: { movie: 10752, tv: 10768 }, western: { movie: 37, tv: 37 },
};

export async function genreNames() {
  const [movie, tv] = await Promise.all([tmdb('/genre/movie/list'), tmdb('/genre/tv/list')]);
  const names = Object.fromEntries([...tv.genres, ...movie.genres].map(g => [g.id, g.name[0].toUpperCase() + g.name.slice(1)]));
  return Object.fromEntries(Object.entries(GENRES).map(([k, g]) => [k, names[g.movie] || names[g.tv] || k]));
}
