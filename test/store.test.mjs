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
for (const f of ['store.js', 'session.js']) fs.copyFileSync(new URL(`../js/${f}`, import.meta.url), path.join(dir, f));
fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
fs.writeFileSync(path.join(dir, 'cloud.js'), `
export const db = {};
let fail = false;
export const setFail = v => { fail = v; };
const check = () => { if (fail) throw new Error('senza rete'); };
export async function load(c, i) { check(); return db[c + i] || null; }
export async function save(c, i, d) { check(); db[c + i] = d; }
export async function update(c, i, change) { check(); db[c + i] = change(db[c + i] || null); }`);
const S = await import(pathToFileURL(path.join(dir, 'store.js')));
const C = await import(pathToFileURL(path.join(dir, 'cloud.js')));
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

