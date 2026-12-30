// Capitoli ricavati dai tempi di TheIntroDB. Si lancia con: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { chapters, chapterAt } = await import(`data:text/javascript;base64,${fs.readFileSync(new URL('../js/chapters.js', import.meta.url)).toString('base64')}`);
const short = list => list.map(x => `${x.name} ${Math.round(x.from)}-${Math.round(x.to)}`);

test('an episode with a cold open', () => {
  const list = chapters({ intro: [{ start_ms: 314499, end_ms: 331126 }], credits: [{ start_ms: 2848809, end_ms: null }] }, 2900);
  assert.deepEqual(short(list), ['opening 0-314', 'intro 314-331', 'main 331-2849', 'credits 2849-2900']);
  assert.equal(chapterAt(list, 320).name, 'intro');
  assert.equal(chapterAt(list, 2900).name, 'credits');
});
test('empty and misplaced marks are left out', () => {
  const list = chapters({ recap: [{ start_ms: 0, end_ms: 0 }], intro: [{ start_ms: 274689, end_ms: 324123 }], credits: [{ start_ms: 275985, end_ms: 324887 }, { start_ms: 3193450, end_ms: null }] }, 3300);
  assert.deepEqual(short(list), ['opening 0-275', 'intro 275-324', 'main 324-3193', 'credits 3193-3300']);
});
test('a movie: no start time, and the end of the file is not a scene', () => {
  const data = { intro: [{ start_ms: null, end_ms: 40500 }], credits: [{ start_ms: 7755698, end_ms: 8164197 }] };
  assert.deepEqual(short(chapters(data, 8177)), ['intro 0-41', 'main 41-7756', 'credits 7756-8177']);
  assert.deepEqual(short(chapters(data, 8300)).slice(-1), ['after 8164-8300']);
});
test('only credits, no data, no length', () => {
  assert.deepEqual(short(chapters({ credits: [{ start_ms: 900000, end_ms: null }] }, 1000)), ['main 0-900', 'credits 900-1000']);
  assert.deepEqual(chapters(null, 1000), []);
  assert.deepEqual(chapters({}, 1000), []);
  assert.deepEqual(chapters({ credits: [{ start_ms: 1, end_ms: null }] }, 0), []);
});
