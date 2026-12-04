// The playground's Recent list: the last ten docs in this browser's localStorage, newest first, each at
// most 2 MB; a store that refuses gives null (no list) and throws nothing. In-memory storage, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearRecent, FULL_NOTE, keepRecent, MAX_RECENT, readRecent, RECENT_KEY, removeRecent, TOO_BIG_NOTE } from './playground/recent.js';

const memory = (held = {}) => ({
  held,
  getItem: (key) => (key in held ? held[key] : null),
  setItem: (key, value) => void (held[key] = String(value)),
  removeItem: (key) => void delete held[key],
});
const refuses = () => assert.fail('SecurityError');
const blocked = { getItem: refuses, setItem: refuses, removeItem: refuses };
const doc = (title, ...texts) => JSON.stringify({ title, blocks: [{ type: 'heading', level: 1, text: title }, ...texts.map((value) => ({ type: 'paragraph', content: [{ type: 'text', value }] }))] }, null, 2);

test('three docs opened are listed newest first, each with its title, time and first words', () => {
  const storage = memory();
  keepRecent(storage, { text: doc('Tides', 'High water at noon.') }, 1000);
  keepRecent(storage, { text: doc('Harbour', 'Boats   come\nin.') }, 2000);
  const { list } = keepRecent(storage, { text: JSON.stringify({ blocks: [{ type: 'heading', text: 'Charts' }] }) }, 3000);
  assert.deepEqual(list.map((e) => [e.title, e.at, e.excerpt]), [['Charts', 3000, ''], ['Harbour', 2000, 'Boats come in.'], ['Tides', 1000, 'High water at noon.']]);
  assert.deepEqual([readRecent(storage), Object.keys(storage.held)], [list, [RECENT_KEY]], 'the store holds what keepRecent gave, under its own key');
});

test('reopening an entry gives back its doc; its edits update it in place and move it to the top', () => {
  const storage = memory();
  const tides = keepRecent(storage, { text: doc('Tides', 'one') }, 1000);
  keepRecent(storage, { text: doc('Harbour', 'two') }, 2000);
  const entry = readRecent(storage).find((e) => e.id === tides.id);
  assert.equal(entry.text, doc('Tides', 'one'), 'the doc comes back as it was kept');
  const { list } = keepRecent(storage, { id: entry.id, text: doc('Tides', 'one, edited') }, 3000);
  assert.deepEqual(list.map((e) => [e.id, e.title, e.excerpt]), [[tides.id, 'Tides', 'one, edited'], [list[1].id, 'Harbour', 'two']]);
  assert.equal(keepRecent(storage, { id: entry.id, text: '{ "title": "Tid' }, 4000).list[0].title, 'Tides', 'a half-typed doc keeps its last title');
});

test('an eleventh doc drops the oldest', () => {
  const storage = memory();
  for (let i = 0; i <= MAX_RECENT; i++) keepRecent(storage, { text: doc(`Doc ${i}`, 'x') }, 100 + i);
  const titles = readRecent(storage).map((e) => e.title);
  assert.deepEqual([titles.length, titles[0], titles.includes('Doc 0')], [MAX_RECENT, `Doc ${MAX_RECENT}`, false]);
});

test('a 3 MB doc is not kept, and says why', () => {
  const storage = memory();
  keepRecent(storage, { text: doc('Small', 'x') }, 1);
  const before = storage.held[RECENT_KEY];
  const big = keepRecent(storage, { text: doc('Big', 'x'.repeat(3_000_000)) }, 2);
  assert.equal(big.note, TOO_BIG_NOTE);
  assert.equal(storage.held[RECENT_KEY], before, 'the store is untouched');
  assert.deepEqual(big.list.map((e) => e.title), ['Small']);
});

test('a folder doc keeps its path, not its text, and is one entry per path', () => {
  const storage = memory();
  keepRecent(storage, { path: 'notes/tides.md', text: doc('Tides', 'one') }, 1);
  const { list } = keepRecent(storage, { path: 'notes/tides.md', text: doc('Tides', 'two') }, 2);
  assert.deepEqual(list.map((e) => [e.path, e.text, e.excerpt]), [['notes/tides.md', undefined, 'two']]);
});

test('Remove drops one entry and Clear all forgets them all', () => {
  const storage = memory();
  const a = keepRecent(storage, { text: doc('A', 'a') }, 1);
  keepRecent(storage, { text: doc('B', 'b') }, 2);
  assert.deepEqual(removeRecent(storage, a.id).map((e) => e.title), ['B']);
  assert.deepEqual(readRecent(storage).map((e) => e.title), ['B']);
  assert.deepEqual([clearRecent(storage), RECENT_KEY in storage.held], [[], false]);
});

test('a store that is missing or throws gives no list and throws nothing', () => {
  for (const storage of [null, blocked]) {
    assert.equal(readRecent(storage), null);
    assert.equal(keepRecent(storage, { text: doc('A', 'a') }), null);
    assert.equal(removeRecent(storage, 1), null);
    assert.equal(clearRecent(storage), null);
  }
});

test('a full store drops the oldest until the new doc fits; one that keeps nothing says why', () => {
  const storage = memory();
  keepRecent(storage, { text: doc('Old', 'o') }, 1);
  keepRecent(storage, { text: doc('Mid', 'm') }, 2);
  const roomFor = (count) => ({ ...storage, setItem: (key, value) => (JSON.parse(value).length > count ? refuses() : storage.setItem(key, value)) });
  assert.deepEqual(keepRecent(roomFor(2), { text: doc('New', 'n') }, 3).list.map((e) => e.title), ['New', 'Mid']);
  const none = keepRecent(roomFor(0), { text: doc('Newer', 'n') }, 4);
  assert.equal(none.note, FULL_NOTE);
  assert.deepEqual(none.list.map((e) => e.title), ['New', 'Mid'], 'the list stays as it was');
});

test('a damaged list starts again', () => {
  assert.deepEqual(keepRecent(memory({ [RECENT_KEY]: '{not json' }), { text: doc('A', 'a') }, 1).list.map((e) => e.title), ['A']);
});
