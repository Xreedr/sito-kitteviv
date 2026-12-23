// "Guarda sulla TV": il telefono lascia scritto nel cloud cosa far partire e Kitteviv aperto sulla TV lo prende.
// Il video sta nel player di un altro sito, quindi il normale tasto Chromecast non può mandarlo.
//
// playlists.cast = { type, id, s, e, t, at, done }   t: secondo da cui partire, done: una TV l'ha preso
// Sta nel documento delle liste perché ognuno può già scriverci. L'app per Android TV fa lo stesso (tv/src/cast.rs).
import { currentUser } from './session.js';
import { load, update } from './cloud.js';
import { sync, getVideo, watchUrl } from './store.js';
import { t } from './i18n.js';
import { button, busy, toast } from './ui.js';
import { isTV } from './remote.js';

const LOOK_EVERY = 5000, ANSWERS = 8, ANSWER_EVERY = 2000;
const readCast = doc => { try { return JSON.parse(doc.cast) || null; } catch (error) { return null; } };
const pause = ms => new Promise(done => setTimeout(done, ms));

// ── Dal telefono ──

// true se una TV l'ha preso. Se non risponde nessuna, la richiesta resta valida per due minuti.
export async function sendToTV({ type, id, s, e }) {
  await sync(); // la TV deve trovare anche il punto a cui sei
  const user = currentUser(), at = Date.now();
  const cast = { type, id: Number(id), at, t: getVideo(type, id, s, e).resumeAt, ...(type === 'tv' && { s, e }) };
  await update('playlists', user, doc => ({ at: 0, ...doc, cast: JSON.stringify(cast) }));
  for (let i = 0; i < ANSWERS; i++) {
    await pause(ANSWER_EVERY);
    const now = readCast(await load('playlists', user).catch(() => null));
    if (now && now.at === at && now.done) return true;
  }
  return false;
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
        taken = await sendToTV(what());
        toast(t(taken ? 'cast_started' : 'cast_none'));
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

export async function listenForCast() {
  let last = 0, lookedAt = 0;
  for (;;) {
    if (isTV() && document.visibilityState === 'visible') {
      try {
        const cast = readCast(await load('playlists', currentUser())), now = Date.now();
        if (isForTV(cast, last, lookedAt, now) && await takeCast(cast)) {
          await sync();
          location.href = watchUrl(cast.type === 'tv' ? 'tv' : 'movie', Number(cast.id), Number(cast.s), Number(cast.e));
          return;
        }
        last = cast ? cast.at : 0;
        lookedAt = now;
      } catch (error) { /* senza rete si riprova al prossimo giro */ }
    }
    await pause(LOOK_EVERY);
  }
}
