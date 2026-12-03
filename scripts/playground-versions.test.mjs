// The playground's Versions keep snapshots of the doc in localStorage on a download, a share link
// and ten minutes of edits: at most 30 per title and 5 MB in all, the oldest dropped first; a store
// that refuses turns the panel into a note. Run on an in-memory storage stand-in, no browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepVersion, MAX_STORE_BYTES, MAX_VERSIONS, OFF_NOTE, readVersions, restoreEdit, VERSIONS_KEY, versionRows } from './playground/versions.js';

const memory = (held = {}) => ({
  held,
  getItem: (key) => (key in held ? held[key] : null),
  setItem: (key, value) => void (held[key] = String(value)),
});
const fullOnWrite = { getItem: () => null, setItem() { throw new Error('QuotaExceededError'); } };
const doc = (title, ...texts) => JSON.stringify({ title, blocks: texts.map((text) => ({ type: 'paragraph', text })) }, null, 2);

test('a download and a share make two snapshots, listed newest first with words and the change in blocks', () => {
  const storage = memory();
  keepVersion(storage, doc('Notes', 'one two'), 'download', 1000);
  const { list } = keepVersion(storage, doc('Notes', 'one two', 'three'), 'share', 2000);
  assert.equal(list.length, 2);
  assert.deepEqual(readVersions(storage).list, list, 'the store holds what keepVersion gave');
  const rows = versionRows(list, 'Notes');
  assert.deepEqual(rows.map((r) => [r.why, r.at, r.words, r.blocks, r.change]), [
    ['share', 2000, 3, 2, '+1 block'],
    ['download', 1000, 2, 1, 'first'],
  ]);
  assert.deepEqual(versionRows(list, 'Other'), [], 'another title lists none');
});

test('the 31st snapshot of a title drops its first; other titles keep theirs', () => {
  const storage = memory();
  keepVersion(storage, doc('Other', 'stays'), 'share', 1);
  for (let i = 0; i <= MAX_VERSIONS; i++) keepVersion(storage, doc('Notes', `take ${i}`), 'edits', 100 + i);
  const { list } = readVersions(storage);
  const notes = list.filter((v) => v.title === 'Notes');
  assert.equal(notes.length, MAX_VERSIONS);
  assert.equal(notes[0].at, 101, 'take 0 is gone');
  assert.equal(list.filter((v) => v.title === 'Other').length, 1);
});

test('Restore gives back the stored doc as one change over the whole editor', () => {
  const storage = memory();
  const kept = doc('Notes', 'as it was');
  const { list } = keepVersion(storage, kept, 'download', 5);
  const now = doc('Notes', 'a bad paste', 'and more');
  const edit = restoreEdit(now, list[0]);
  assert.deepEqual(edit, { start: 0, end: now.length, replacement: kept });
  assert.equal(now.slice(0, edit.start) + edit.replacement + now.slice(edit.end), kept);
  assert.ok(restoreEdit(now, { json: '{ nope' }).error);
});

test('a store that throws on write, or on read, hides the panel behind its note and throws nothing', () => {
  assert.deepEqual(keepVersion(fullOnWrite, doc('Notes', 'x'), 'share'), { note: OFF_NOTE });
  const blocked = { getItem() { throw new Error('SecurityError'); }, setItem() {} };
  assert.deepEqual(readVersions(blocked), { note: OFF_NOTE });
  assert.deepEqual(readVersions(null), { note: OFF_NOTE });
});

test('the 5 MB cap drops the oldest snapshots first; a text that does not parse is not kept', () => {
  const storage = memory();
  const big = (n) => doc(`Doc ${n}`, 'x'.repeat(400_000));
  for (let n = 0; n < 14; n++) keepVersion(storage, big(n), 'download', n);
  const { list } = readVersions(storage);
  assert.ok(storage.held[VERSIONS_KEY].length <= MAX_STORE_BYTES, 'the store stays under the cap');
  assert.ok(list.length < 14 && list.length > 1);
  assert.equal(list.at(-1).at, 13, 'the newest is kept');
  assert.equal(list[0].at, 14 - list.length, 'the oldest went first');
  assert.equal(keepVersion(storage, '{ not json', 'edits').list.length, list.length);
});
