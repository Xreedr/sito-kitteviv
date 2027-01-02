import test from 'node:test';
import assert from 'node:assert/strict';
import { isCode, newCode, cleanRoom, present, minuteAt, lastMinute, difference } from '../js/together.js';

const now = (x = {}) => ({ type: 'tv', id: '1', s: 1, e: 2, t: 100, paused: false, at: 1000000, by: 'anna', n: 'a', ...x });
const mine = (x = {}) => ({ s: 1, e: 2, t: 110, d: 2400, paused: false, ...x });
const later = 1000000 + 10000;

test('i codici sono validi e diversi', () => {
  assert.ok(isCode(newCode()));
  assert.notEqual(newCode(), newCode());
  for (const bad of ['', null, 'abc', '../history/ab', 'ABCDEFGHIJKL']) assert.equal(isCode(bad), false);
});

test('il minuto avanza solo se il video va', () => {
  assert.equal(minuteAt(now(), later), 110);
  assert.equal(minuteAt(now({ paused: true }), later), 100);
  assert.equal(minuteAt(now(), 0), 100);
});

test('stanza vuota: il video è fermo a quando è uscito l’ultimo', () => {
  assert.equal(lastMinute({ now: now(), people: [{ at: 1000000 + 30000 }] }), 130);
  assert.equal(lastMinute({ now: now(), people: [{ at: 0 }] }), 100);
});

test('le differenze che contano', () => {
  assert.equal(difference(now(), mine(), later), null);
  assert.equal(difference(now(), mine({ t: 105 }), later), null);
  assert.equal(difference(now(), mine({ t: 90 }), later), 'minute');
  assert.equal(difference(now(), mine({ e: 3 }), later), 'episode');
  assert.equal(difference(now({ paused: true }), mine(), later), 'pause');
  assert.equal(difference(now(), mine({ paused: true }), later), 'play');
});

test('chi ha finito non viene fatto ripartire', () => {
  assert.equal(difference(now({ t: 2395 }), mine({ t: 2400, paused: true }), later), null);
});

test('di quello che arriva si tiene solo il necessario', () => {
  assert.equal(cleanRoom(null), null);
  assert.equal(cleanRoom({ now: { id: 'x' } }), null);
  const r = cleanRoom({ now: { id: 5, type: 'boh', t: 'x', at: { toMillis: () => 7 } }, people: { k: { name: 'anna', avatar: '../x', at: 9 } } });
  assert.deepEqual([r.now.type, r.now.id, r.now.t, r.now.at], ['movie', '5', 0, 7]);
  assert.equal(r.people[0].avatar, null);
});

test('chi tace da un minuto non c’è più', () => {
  const people = [{ key: 'b', at: 100000 }, { key: 'a', at: 90000 }, { key: 'c', at: 10000 }];
  assert.deepEqual(present(people, 110000).map(x => x.key), ['a', 'b']);
});
