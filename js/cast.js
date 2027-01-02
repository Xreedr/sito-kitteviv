// "Guarda sulla TV": il telefono lascia scritto nel cloud cosa far partire e Kitteviv aperto sulla TV lo prende.
// Il video sta nel player di un altro sito, quindi il normale tasto Chromecast non può mandarlo.
//
// playlists.cast = { type, id, s, e, t, source, at, done }   t: secondo da cui partire, source: quale fonte (0 è VixSrc), done: una TV l'ha preso
// Mentre guardi, il telefono fa da telecomando (js/tv-control.js):
// playlists.tv    = { by, at, got, type, id, s, e, name, t, d, paused, ours, next }   lo scrive la TV. by: quale TV, got: ultimo comando eseguito
// playlists.press = { at, to, do, t }   lo scrive il telefono. do: play, pause, seek, next, stop
// Sta nel documento delle liste perché ognuno può già scriverci. L'app per Android TV fa lo stesso (tv/src/cast.rs).
import { currentUser } from './session.js';
import { load, update } from './cloud.js';
import { sync, getVideo, watchUrl } from './store.js';
import { t } from './i18n.js';
import { button, busy, toast } from './ui.js';
import { isTV } from './remote.js';

const QUICK = 1500, QUICK_FOR = 10 * 60000;
const LOOK_EVERY = 5000, ANSWERS = 8, ANSWER_EVERY = 2000;
export const readField = (doc, name) => { try { return JSON.parse(doc[name]) || null; } catch (error) { return null; } };
const readCast = doc => readField(doc, 'cast');
export const CASTED = 'kitteviv-cast';
const pause = ms => new Promise(done => setTimeout(done, ms));

// ── Dal telefono ──

// true se una TV l'ha preso. Se non risponde nessuna, la richiesta resta valida per due minuti.
export async function sendToTV({ type, id, s, e, source = 0 }) {
  await sync(); // la TV deve trovare anche il punto a cui sei
  const user = currentUser(), at = Date.now();
  const cast = { type, id: Number(id), at, source, t: getVideo(type, id, s, e).resumeAt, ...(type === 'tv' && { s, e }) };
  await update('playlists', user, doc => ({ at: 0, ...doc, cast: JSON.stringify(cast) }));
  for (let i = 0; i < ANSWERS; i++) {
    await pause(ANSWER_EVERY);
    const now = readCast(await load('playlists', user).catch(() => null));
    if (now && now.at === at && now.done) return true;
  }
  return false;
}

export const sendOrder = order => update('playlists', currentUser(), doc => ({ at: 0, ...doc, press: JSON.stringify(order) }));

// Una TV spenta all'improvviso non lo dice: se tace troppo a lungo si considera ferma.
const SILENCE = 75000;
export function isPlaying(tv, seenAt, fresh, now) {
  if (!tv) return false;
  return now - seenAt < SILENCE && (fresh || Math.abs(now - tv.at) < SILENCE);
}
// La TV scrive ogni tanto: in mezzo il minuto si calcola. Se non l'abbiamo vista scrivere conta anche il tempo già passato.
export function minuteOf(tv, seenAt, fresh, now) {
  if (tv.paused) return tv.t;
  const before = fresh ? 0 : Math.max(0, seenAt - tv.at);
  return Math.min(tv.d || Infinity, tv.t + (now - seenAt + before) / 1000);
}

// what() dice cosa mandare. Alla fine si chiama after(true) se è partito sulla TV. Sulla TV il pulsante non serve.
export function castButton(what, after) {
  if (isTV()) return null;
  const btn = button(t('watch_on_tv'), {
    iconName: 'cast',
    onclick: async () => {
      busy(btn, t('cast_looking'));
      let taken = false;
      try {
        const { name = '', d = 0, ...title } = what();
        taken = await sendToTV(title);
        if (taken) {
          const video = getVideo(title.type, title.id, title.s, title.e);
          dispatchEvent(new CustomEvent(CASTED, { detail: { ...title, by: '', at: Date.now(), name, t: video.resumeAt, d: video.d || d, paused: false, ours: !title.source, next: false } }));
        }
        if (taken) toast(t('cast_started')); else toast(t('cast_none'), null, 'tv-spenta');
      } catch (error) { toast(t('cast_error')); }
      after(taken);
    },
  });
  return btn;
}

// ── Sulla TV ──

// Se si guarda di continuo basta che la richiesta sia nuova: gli orologi possono non andare d'accordo.
// Appena accesa la TV, invece, valgono solo quelle degli ultimi due minuti.
export function isForTV(cast, last, lookedAt, now) {
  if (!cast || cast.done) return false;
  return now - lookedAt < 60000 ? cast.at !== last : Math.abs(now - cast.at) < 120000;
}

// Con più TV accese parte solo la prima che arriva.
export async function takeCast(cast) {
  let mine = false;
  await update('playlists', currentUser(), doc => {
    const now = readCast(doc);
    mine = Boolean(now && now.at === cast.at && !now.done);
    return mine ? { ...doc, cast: JSON.stringify({ ...now, done: true }) } : null;
  });
  return mine;
}

// Che TV è: se ne sono accese due, i comandi vanno solo a quella che si sta guardando.
const myId = () => {
  let id = null;
  try { id = localStorage.getItem('ms_tv_id'); if (!id) localStorage.setItem('ms_tv_id', id = `web${Date.now()}`); } catch (error) { /* memoria bloccata */ }
  return id || 'web';
};

// Scrive lo stato solo quando cambia qualcosa che il telefono non può calcolare da sé, e ogni tanto per dire che è accesa.
export function mustTell(told, now) {
  if (!told) return true;
  const passed = now.at - told.at;
  const same = ['type', 'id', 's', 'e', 'name', 'd', 'paused', 'ours', 'next', 'got'].every(k => told[k] === now[k]);
  if (!same) return true;
  if (passed < 3000) return false;
  const expected = told.t + (told.paused ? 0 : passed / 1000);
  return Math.abs(now.t - expected) > 5 || passed > 30000;
}

// player: { state(), order(o) }, solo dove c'è il video. state() è null finché non parte.
export async function listenForCast(player) {
  let last = 0, lookedAt = 0;
  let lastOrder = null, got = 0, told = null, telling = false, quickUntil = 0;
  const me = isTV() && myId();
  const tell = async () => {
    const state = player.state();
    if (!state || telling || document.visibilityState !== 'visible') return;
    const now = { by: me, at: Date.now(), got, ...state, t: Math.floor(state.t), d: Math.floor(state.d) };
    if (!mustTell(told, now)) return;
    telling = true;
    try {
      await update('playlists', currentUser(), doc => ({ at: 0, ...doc, tv: JSON.stringify(now) }));
      told = now;
    } catch (error) { await pause(3000); }
    telling = false;
  };
  if (isTV() && player) setInterval(tell, 1000);
  for (;;) {
    if (isTV() && document.visibilityState === 'visible') {
      try {
        const doc = await load('playlists', currentUser()), now = Date.now();
        const cast = readCast(doc), order = readField(doc, 'press');
        if (player) {
          const at = order ? order.at : 0;
          // Il primo che si trova è di prima. Chi ha mandato il video o un comando ne manderà altri: si guarda più spesso.
          if (lastOrder === null) { if (cast && Math.abs(now - cast.at) < 120000) quickUntil = now + QUICK_FOR; }
          else if (at !== lastOrder && order.to === me) { quickUntil = now + QUICK_FOR; got = at; player.order(order); }
          lastOrder = at;
        } else if ((readField(doc, 'tv') || {}).by === me) {
          await update('playlists', currentUser(), d => ({ ...d, tv: '' })); // qui non si guarda più niente
        }
        if (isForTV(cast, last, lookedAt, now) && await takeCast(cast)) {
          await sync();
          location.href = watchUrl(cast.type === 'tv' ? 'tv' : 'movie', Number(cast.id), Number(cast.s), Number(cast.e)) + (cast.source ? `&source=${Number(cast.source)}` : '');
          return;
        }
        last = cast ? cast.at : 0;
        lookedAt = now;
      } catch (error) { /* senza rete si riprova al prossimo giro */ }
    }
    await pause(Date.now() < quickUntil ? QUICK : LOOK_EVERY);
  }
}
