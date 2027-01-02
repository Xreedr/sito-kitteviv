// "Guarda insieme": più persone sullo stesso video, ognuna col suo player.
// La stanza è un documento che tutti leggono ogni due secondi. Chi ha il link entra (firestore.rules).
//
// rooms/{codice} = {
//   now:    { type, id, s, e, t, paused, at, by, n }   ultimo comando. t: secondo del video quando at, n: cambia a ogni comando
//   people: { chiave: { name, avatar, at, left } }     chi c'è: ognuno riscrive at ogni tanto, left: è uscito
// }
// Gli orologi dei dispositivi non vanno d'accordo: at lo mette il server, e ognuno calcola di quanto il suo sbaglia.
import { currentUser } from './session.js';
import { load, merge } from './cloud.js';
import { AVATARS, getAvatar } from './avatar.js';

const EVERY = 2000, ALIVE = 20000, GONE = 60000;
const FAR = 6;            // secondi di differenza sopportati: riallinearsi ricarica il video
const SLOW = 12;          // se ci mette di più ha avuto bisogno di un tocco (iPhone): da solo non si riallinea

export const isCode = code => /^[a-z0-9]{12}$/.test(code || '');
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(12))].map(x => (x % 36).toString(36)).join('');

const millis = at => (at && at.toMillis ? at.toMillis() : Number(at) || 0);
const number = x => Math.max(0, Number(x) || 0);

// Quello che arriva l'ha scritto un altro: si tiene solo ciò che serve, del tipo giusto.
export function cleanRoom(doc) {
  const now = (doc || {}).now;
  if (!now || !/^\d+$/.test(now.id)) return null;
  return {
    now: {
      type: now.type === 'tv' ? 'tv' : 'movie', id: String(now.id), s: number(now.s), e: number(now.e),
      t: Number(now.t) || 0, paused: Boolean(now.paused), at: millis(now.at), by: String(now.by || ''), n: String(now.n),
    },
    people: Object.entries(doc.people || {}).map(([key, x]) => ({
      key, name: String(x.name || '').slice(0, 40), avatar: AVATARS.includes(x.avatar) ? x.avatar : null, at: millis(x.at), left: Boolean(x.left),
    })),
  };
}

export const present = (people, when) => people.filter(x => !x.left && when - x.at < GONE).sort((a, b) => (a.key < b.key ? -1 : 1));

// A che secondo sono tutti in quel momento.
export const minuteAt = (now, when) => (now.paused ? now.t : now.t + Math.max(0, when - now.at) / 1000);

// Stanza rimasta vuota: il video è fermo a quando se n'è andato l'ultimo.
export const lastMinute = ({ now, people }) => minuteAt(now, Math.max(now.at, ...people.map(x => x.at)));

// In cosa sono diverso dagli altri: 'episode', 'pause', 'play', 'minute', oppure null.
export function difference(now, mine, when, far = FAR) {
  if (now.s !== mine.s || now.e !== mine.e) return 'episode';
  const at = minuteAt(now, when);
  if (!now.paused && mine.d && at > mine.d - 10) return null; // alla fine ognuno finisce da sé
  if (now.paused !== mine.paused) return now.paused ? 'pause' : 'play';
  return Math.abs(at - mine.t) > far ? 'minute' : null;
}

// player: { state(), follow(to) }
//   state() = { type, id, s, e, t, d, paused, live, took }   live: il video scorre, took: secondi che ci ha messo a partire
//   follow({ s, e, t, paused })                              porta il video lì, senza richiamare changed()
// tell: { people(elenco), did(cosa, chi), behind(secondi) }
function room(code, player, tell) {
  const me = newCode();
  let now = null, people = [];
  let skew = 0, bestTrip = Infinity, sent = null;   // ora del server meno la nostra
  let version = 0;                                  // le risposte partite prima di un nostro comando sono vecchie
  let seen = '', pending = null, closed = false, timer = null;
  let aliveAt = 0, movedAt = 0, tries = 0, wait = 3, slow = false;
  const clock = () => Date.now() + skew;

  async function alive() {
    const from = Date.now();
    aliveAt = from;
    await merge('rooms', code, stamp => ({ people: { [me]: { name: currentUser(), avatar: getAvatar() || '', at: stamp } } }));
    sent = { middle: (from + Date.now()) / 2, trip: Date.now() - from };
  }

  async function publish(to) {
    version++;
    const n = newCode();
    const { type, id } = to;
    // Se qui il video si sta ancora caricando, gli altri aspettano lo stesso tempo.
    const t = to.live || to.paused ? to.t : to.t - wait;
    now = { type, id: String(id), s: to.s, e: to.e, t, paused: to.paused, at: clock(), by: currentUser(), n };
    seen = n; tries = 0;
    await merge('rooms', code, stamp => ({ now: { ...now, at: stamp } }));
    version++;
  }

  // Un video che riparte ci mette un po': si punta poco più avanti.
  function follow() {
    movedAt = Date.now();
    player.follow({ s: now.s, e: now.e, paused: now.paused, t: Math.max(0, now.paused ? now.t : minuteAt(now, clock()) + wait) });
  }

  function compare() {
    const mine = player.state();
    if (!mine || pending) return;
    if (mine.live && mine.took != null) { slow = mine.took > SLOW; if (!slow) wait = Math.max(1, mine.took); }
    const news = now.n !== seen;
    const what = difference(now, mine, clock());
    if (news) { seen = now.n; tries = 0; }
    const late = what === 'minute' && mine.live ? Math.round(minuteAt(now, clock()) - mine.t) : 0;
    if (!what) { tell.behind(0); return; }
    if (news) { tell.behind(0); tell.did(what, now.by); follow(); return; }
    if (what !== 'pause' && !mine.live) return;   // si sta ancora caricando, o aspetta un tocco
    if (slow || tries >= 3) { tell.behind(late); return; }
    if (Date.now() - movedAt < 15000) return;
    tries++;
    follow();
  }

  async function look() {
    try {
      if (Date.now() - aliveAt > ALIVE) await alive();
      const from = version;
      const doc = cleanRoom(await load('rooms', code));
      if (closed) return;
      if (doc && from === version) {
        const mine = doc.people.find(x => x.key === me);
        if (mine && sent && sent.trip <= bestTrip) { bestTrip = sent.trip; skew = mine.at - sent.middle; sent = null; }
        now = doc.now; people = doc.people;
        tell.people(present(people, clock()));
        compare();
      }
    } catch (error) { /* senza rete si riprova al prossimo giro */ }
    if (!closed) timer = setTimeout(look, EVERY);
  }

  return {
    code,
    async create() {
      await publish(player.state());
      await alive();
      look();
    },
    // Restituisce da dove partire, oppure null se la stanza non c'è o è di un altro titolo.
    async join(type, id) {
      const doc = cleanRoom(await load('rooms', code));
      if (!doc || doc.now.type !== type || doc.now.id !== String(id)) return null;
      await alive();
      const again = cleanRoom(await load('rooms', code));
      const mine = again.people.find(x => x.key === me);
      if (mine) skew = mine.at - sent.middle;
      now = again.now; people = again.people; seen = now.n;
      const alone = present(people, clock()).length < 2;
      const at = alone ? lastMinute(doc) : minuteAt(now, clock());
      const to = { s: now.s, e: now.e, paused: now.paused, t: Math.max(0, now.paused ? at : at + wait) };
      if (alone) {
        now = { ...now, t: at, at: clock() };
        await merge('rooms', code, stamp => ({ now: { ...now, at: stamp } }));
      }
      movedAt = Date.now();
      return to;
    },
    start: look,
    // Chi guarda ha fatto qualcosa. 'state': pausa, ripresa o episodio. 'minute': si è anche spostato.
    changed(kind) {
      clearTimeout(pending);
      pending = setTimeout(() => {
        pending = null;
        const mine = player.state();
        const what = now && difference(now, mine, clock(), 3);
        if (!what || (what === 'minute' && kind === 'state')) return;
        publish(mine).catch(() => tell.did('error'));
      }, 700);
    },
    align() { tries = 0; follow(); tell.behind(0); },
    leave() {
      closed = true;
      clearTimeout(timer); clearTimeout(pending);
      merge('rooms', code, stamp => ({ people: { [me]: { left: true, at: stamp } } })).catch(() => {});
    },
  };
}

export const newRoom = (player, tell) => room(newCode(), player, tell);
export const oldRoom = room;
