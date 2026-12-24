// Progressi, "Continua a guardare" e liste, con un cloud finto. Si lancia con: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// La memoria del browser. swap() passa a un altro dispositivo e restituisce quello di prima.
const memory = () => {
  let m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k),
    clear: () => m.clear(), swap: (other = new Map()) => { const before = m; m = other; return before; },
  };
};
globalThis.localStorage = memory();
globalThis.sessionStorage = memory();
sessionStorage.setItem('ms_user', 'a');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitteviv-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
for (const f of ['store.js', 'session.js', 'cast.js']) fs.copyFileSync(new URL(`../js/${f}`, import.meta.url), path.join(dir, f));
fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
fs.writeFileSync(path.join(dir, 'cloud.js'), `
export const db = {};
let fail = false;
export const setFail = v => { fail = v; };
const check = () => { if (fail) throw new Error('senza rete'); };
export async function load(c, i) { check(); return db[c + i] || null; }
export async function save(c, i, d) { check(); db[c + i] = d; }
export async function update(c, i, change) { check(); const d = change(db[c + i] || null); if (d) db[c + i] = d; }`);
for (const [f, names] of [['i18n.js', ['t']], ['ui.js', ['button', 'busy', 'toast']], ['remote.js', ['isTV']]]) {
  fs.writeFileSync(path.join(dir, f), names.map(n => `export const ${n} = () => {};`).join(''));
}
const S = await import(pathToFileURL(path.join(dir, 'store.js')));
const C = await import(pathToFileURL(path.join(dir, 'cloud.js')));
const K = await import(pathToFileURL(path.join(dir, 'cast.js')));
console.warn = () => {}; // le prove senza rete avvisano apposta
const reset = () => { localStorage.clear(); for (const k in C.db) delete C.db[k]; C.setFail(false); };

test('finished only during credits',()=>{
  assert.equal(S.isFinished(1200,2700),false);
  assert.equal(S.isFinished(2570,2700),true);
  assert.equal(S.isFinished(6800,7200),false);
  assert.equal(S.isFinished(6905,7200),true);
  assert.equal(S.isFinished(0,0),false);
});

test('resume point',()=>{
  reset();
  S.saveVideo('tv',5,2,4,1394.6,2700);
  const v=S.getVideo('tv',5,2,4);
  assert.equal(v.resumeAt,1392);
  assert.ok(Math.abs(v.ratio-1395/2700)<1e-9);
  assert.equal(v.seen,false);
  S.saveVideo('tv',5,2,4,2695,2700);
  const w=S.getVideo('tv',5,2,4);
  assert.equal(w.resumeAt,0);
  assert.equal(w.seen,true);
  assert.equal(w.ratio,0);
});

test('rewatching keeps "seen", and marking unseen beats the legacy flag',()=>{
  reset();
  localStorage.setItem('ms_a_watched','{"tv_5_s1_e1":true}');
  assert.equal(S.getVideo('tv',5,1,1).seen,true);
  S.saveVideo('tv',5,1,1,100,2700);
  assert.equal(S.getVideo('tv',5,1,1).seen,true);
  S.setSeen('tv',5,1,1,false);
  assert.equal(S.getVideo('tv',5,1,1).seen,false);
});

test('legacy history without minutes invents nothing',()=>{
  reset();
  localStorage.setItem('ms_a_history','[{"id":"9","type":"tv","season":1,"episode":3,"ts":5}]');
  const t=S.playTarget('tv',9);
  assert.deepEqual([t.s,t.e,t.ratio,t.resumeAt],[1,3,0,0]);
});

test('numeric and string ids are the same title',()=>{
  reset();
  S.putInHistory({id:9,type:'tv',season:1,episode:1});
  S.putInHistory({id:'9',type:'tv',season:1,episode:2});
  assert.equal(S.getHistory().length,1);
  assert.equal(S.getHistory()[0].episode,2);
});

test('newest wins between devices, both ways',async()=>{
  reset();
  C.db.historya={items:JSON.stringify([{id:'1',type:'tv',season:1,episode:7,ts:Date.now()+1e4}]),progress:JSON.stringify({tv_1_s1_e7:{t:600,d:2700,at:Date.now()+1e4}})};
  S.putInHistory({id:1,type:'tv',season:1,episode:2});
  S.putInHistory({id:2,type:'movie'});
  S.saveVideo('movie',2,0,0,300,6000);
  assert.equal(await S.sync(),true);
  assert.equal(S.findInHistory('tv',1).episode,7);
  assert.equal(S.getVideo('tv',1,1,7).t,600);
  const r=C.db.historya;
  assert.equal(JSON.parse(r.items).length,2);
  assert.equal(JSON.parse(r.progress).movie_2.t,300);
  assert.equal(await S.sync(),false);
});

test('old-format cloud document still loads',async()=>{
  reset();
  C.db.historya={items:'[{"id":"3","type":"movie","ts":4}]'};
  await S.sync();
  assert.equal(S.getHistory()[0].id,'3');
});

test('a removed title does not come back from another device; undo and rewatch do',async()=>{
  reset();
  C.db.historya={items:'[{"id":"3","type":"movie","ts":4}]'};
  await S.sync();
  const it=S.findInHistory('movie',3);
  S.dropFromHistory('movie',3);
  await S.sync();
  assert.equal(S.getHistory().length,0);
  await new Promise(r=>setTimeout(r,3));
  S.putInHistory(it);
  await S.sync();
  assert.equal(S.getHistory()[0].ts,4);
  assert.equal(JSON.parse(C.db.historya.items).length,1);
});

test('offline keeps local data and never throws',async()=>{
  reset();
  C.setFail(true);
  S.putInHistory({id:1,type:'movie'});
  assert.equal(await S.sync(),false);
  assert.equal(S.getHistory().length,1);
});

test('lists: newest wins, legacy cloud list is kept',async()=>{
  reset();
  C.db.playlistsa={items:'[{"id":"x","name":"v","items":[]}]'};
  assert.equal(await S.syncLists(),true);
  assert.equal(S.getLists()[0].name,'v');
  S.toggleInList('x',{id:5,type:'tv'});
  assert.equal(S.inList(S.getLists()[0],'tv','5'),true);
  assert.equal(await S.syncLists(),false);
  assert.equal(S.getLists()[0].items.length,1);
});

const cloudLists = () => JSON.parse(C.db.playlistsa.items);

test('a list made on the phone survives a change on a computer that has not seen it', async () => {
  reset();
  const old = S.createList('Old');
  await S.syncLists();
  const computer = localStorage.swap();
  await S.syncLists();
  await new Promise(r => setTimeout(r, 3));
  S.createList('Saturday');
  await S.syncLists();
  localStorage.swap(computer);
  S.toggleInList(old.id, { id: 1, type: 'movie' });
  assert.equal(await S.syncLists(), false); // la modifica è già partita da sola
  assert.deepEqual(cloudLists().map(x => [x.name, x.items.length]), [['Saturday', 0], ['Old', 1]]);
  assert.deepEqual(S.getLists(), cloudLists());
});

test('a new device keeps the cloud lists when one is created before they arrive', async () => {
  reset();
  C.db.playlistsa = { items: '[{"id":"x","name":"Old","items":[]}]', at: 5 };
  S.createList('New');
  await S.syncLists();
  assert.deepEqual(cloudLists().map(x => x.name), ['New', 'Old']);
});

test('list changes made offline are sent later', async () => {
  reset();
  C.db.playlistsa = { items: '[{"id":"x","name":"Old","items":[]}]', at: 5 };
  await S.syncLists();
  C.setFail(true);
  S.toggleInList('x', { id: 1, type: 'movie' });
  await S.syncLists();
  assert.equal(S.getLists()[0].items.length, 1);
  assert.equal(cloudLists()[0].items.length, 0);
  C.setFail(false);
  await S.syncLists();
  assert.equal(cloudLists()[0].items.length, 1);
});

test('undo puts a title or a list back in its place', async () => {
  reset();
  const items = [1, 2, 3].map(id => ({ id, type: 'movie' }));
  C.db.playlistsa = { items: JSON.stringify([{ id: 'x', name: 'X', items }, { id: 'y', name: 'Y', items: [] }, { id: 'z', name: 'Z', items: [] }]), at: 5 };
  await S.syncLists();
  const before = S.getLists();
  const undoTitle = S.removeFromList('x', items[1]);
  assert.equal(S.getLists()[0].items.length, 2);
  undoTitle();
  const undoList = S.deleteList('y');
  assert.equal(S.getLists().length, 2);
  undoList();
  await S.syncLists();
  assert.deepEqual(S.getLists(), before);
  assert.deepEqual(cloudLists(), before);
});

test('lists the previous version could not send are sent now', async () => {
  reset();
  C.db.playlistsa = { items: '[]', at: 5 };
  localStorage.setItem('ms_a_playlists', '[{"id":"x","name":"Unsent","items":[]}]');
  localStorage.setItem('ms_a_playlists_at', '9');
  await S.syncLists();
  assert.equal(cloudLists()[0].name, 'Unsent');
});

test('long shows keep their marks after a sync', async () => {
  reset();
  for (let i = 1; i <= 650; i++) S.setSeen('tv', 7, 1, i, true);
  await S.sync();
  for (let i = 1; i <= 650; i++) assert.equal(S.getVideo('tv', 7, 1, i).seen, true);
});

test('an episode marked unwatched stays so after playing part of it', () => {
  reset();
  localStorage.setItem('ms_a_watched', '{"tv_5_s1_e1":true}');
  S.setSeen('tv', 5, 1, 1, false);
  S.saveVideo('tv', 5, 1, 1, 100, 2700);
  assert.equal(S.getVideo('tv', 5, 1, 1).seen, false);
});

test('the TV takes only new requests',()=>{
  const now=1e12, cast={at:now-1000};
  assert.equal(K.isForTV(null,0,0,now),false);
  assert.equal(K.isForTV({...cast,done:true},0,0,now),false);
  assert.equal(K.isForTV(cast,0,0,now),true);                          // TV appena aperta
  assert.equal(K.isForTV({at:now-3600e3},0,0,now),false);              // richiesta di un'ora fa
  assert.equal(K.isForTV({at:now-3600e3},5,now-5000,now),true);        // orologio sbagliato, ma richiesta nuova
  assert.equal(K.isForTV(cast,cast.at,now-5000,now),false);            // già vista
  assert.equal(K.isForTV({at:now-3600e3},5,now-8*3600e3,now),false);   // TV rimasta spenta
});

test('one TV takes the request, the lists survive',async()=>{
  reset();
  S.createList('Mia'); await S.syncLists();
  S.saveVideo('tv',7,1,2,600,2700);
  const sent=K.sendToTV({type:'tv',id:'7',s:1,e:2});
  while(!(C.db.playlistsa||{}).cast) await new Promise(r=>setTimeout(r,5));
  const cast=JSON.parse(C.db.playlistsa.cast);
  assert.deepEqual([cast.id,cast.s,cast.e,cast.t],[7,1,2,597]);
  S.createList('Altra'); await S.syncLists(); // una modifica alle liste non cancella la richiesta
  assert.deepEqual([await K.takeCast(cast),await K.takeCast(cast)],[true,false]);
  assert.equal(await sent,true);
  assert.equal(JSON.parse(C.db.playlistsa.items).length,2);
});

test('a request alone does not hide lists still on the device',async()=>{
  reset();
  localStorage.setItem('ms_a_playlists',JSON.stringify([{id:'x',name:'Mia',items:[]}]));
  C.db.playlistsa={at:0,cast:'{}'};
  await S.syncLists();
  assert.equal(S.getLists().length,1);
});

test('the phone follows the TV without asking all the time',()=>{
  const now=1e12, tv={at:now-20000,t:100,d:2700,paused:false};
  assert.equal(K.isPlaying(null,now,true,now),false);
  assert.equal(K.isPlaying(tv,now,false,now),true);
  assert.equal(K.isPlaying({...tv,at:now-3600e3},now,false,now),false);     // TV spenta da un'ora
  assert.equal(K.isPlaying({...tv,at:now-3600e3},now-5000,true,now),true);  // orologio sbagliato, ma l'abbiamo vista scrivere
  assert.equal(K.isPlaying(tv,now-80000,true,now),false);                   // tace da troppo
  assert.equal(K.minuteOf(tv,now,false,now),120);
  assert.equal(K.minuteOf(tv,now-3000,true,now),103);
  assert.equal(K.minuteOf({...tv,paused:true},now-3000,true,now),100);
});

test('the TV writes only what the phone cannot guess',()=>{
  const told={at:0,t:100,paused:false,got:0};
  assert.equal(K.mustTell(null,told),true);
  assert.equal(K.mustTell(told,{...told,at:10000,t:110}),false);
  assert.equal(K.mustTell(told,{...told,at:10000,t:200}),true);
  assert.equal(K.mustTell(told,{...told,at:1000,t:101,paused:true}),true);
  assert.equal(K.mustTell(told,{...told,at:31000,t:131}),true);
});
