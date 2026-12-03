// The playground's Versions: a snapshot of the doc on each download, share link and ten minutes of
// edits, at most 30 per doc title and 5 MB in all, the oldest dropped; Restore is one edit, and a
// store that refuses turns the pane off with its note.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepVersion, listVersions, MAX_VERSIONS, restoreOf, VERSIONS_KEY, VERSIONS_OFF } from './playground/versions.js';
import { MAX_DOC_BYTES } from './playground/share.js';

const memory = (held = {}) => ({
  held,
  getItem: (key) => (key in held ? held[key] : null),
  setItem: (key, value) => void (held[key] = String(value)),
});
const refusesWrites = { getItem: () => null, setItem() { throw new Error('QuotaExceededError'); } };
const T = 1_796_000_000_000;
const doc = (title, ...texts) => JSON.stringify({ title, blocks: texts.map((text) => ({ type: 'paragraph', text })) }, null, 2);

test('a download and a share make two snapshots, listed newest first with words and the change in blocks', () => {
  const storage = memory();
  assert.deepEqual(keepVersion(storage, doc('Notes', 'one two'), 'download', T), { kept: true });
  assert.deepEqual(keepVersion(storage, doc('Notes', 'one two', 'three'), 'share', T + 1000), { kept: true });
  assert.deepEqual(keepVersion(storage, doc('Notes', 'one two', 'three'), 'share', T + 2000), { kept: false }, 'the same doc again adds nothing');
  const { rows } = listVersions(storage, 'Notes');
  assert.deepEqual(rows.map((r) => [r.at, r.why, r.words, r.change]), [
    [T + 1000, 'share', '3 words', 'blocks: 1 added'],
    [T, 'download', '2 words', 'first kept'],
  ]);
  assert.deepEqual(listVersions(storage, 'Other'), { rows: [] }, 'versions are kept per title');
});

test('the 31st version drops the first', () => {
  const storage = memory();
  for (let i = 0; i <= MAX_VERSIONS; i++) keepVersion(storage, doc('Long', `v${i}`), 'edits', T + i);
  const { rows } = listVersions(storage, 'Long');
  assert.equal(rows.length, MAX_VERSIONS);
  assert.equal(rows.at(-1).doc.blocks[0].text, 'v1');
  assert.equal(rows[0].doc.blocks[0].text, `v${MAX_VERSIONS}`);
});

test('Restore gives back the stored doc as one edit over the whole editor', () => {
  const storage = memory();
  keepVersion(storage, doc('Notes', 'kept'), 'download', T);
  const [row] = listVersions(storage, 'Notes').rows;
  const now = doc('Notes', 'a bad paste');
  const edit = restoreOf(now, row);
  assert.deepEqual([edit.start, edit.end], [0, now.length]);
  assert.equal(edit.replacement, doc('Notes', 'kept'));
});

test('a store that throws on write turns the pane off with its note; a doc over the size limit is not kept', () => {
  assert.deepEqual(keepVersion(refusesWrites, doc('Notes', 'x'), 'download', T), { off: true });
  assert.deepEqual(keepVersion(null, doc('Notes', 'x'), 'download', T), { off: true });
  const blocked = { getItem() { throw new Error('SecurityError'); } };
  assert.deepEqual(listVersions(blocked, 'Notes'), { off: true });
  assert.match(VERSIONS_OFF, /^Versions are off/);
  const storage = memory();
  assert.deepEqual(keepVersion(storage, doc('Big', 'a'.repeat(MAX_DOC_BYTES)), 'download', T), { kept: false });
  assert.equal(storage.held[VERSIONS_KEY], undefined);
  assert.deepEqual(keepVersion(storage, '{"blocks": [', 'edits', T), { kept: false }, 'JSON that does not parse is not kept');
});

test('the store cap drops the oldest version of any title first', () => {
  const storage = memory();
  const cap = 2_000;
  keepVersion(storage, doc('A', 'x'.repeat(600)), 'download', T, cap);
  keepVersion(storage, doc('B', 'y'.repeat(600)), 'download', T + 1, cap);
  keepVersion(storage, doc('A', 'z'.repeat(600)), 'share', T + 2, cap);
  assert.ok(storage.held[VERSIONS_KEY].length <= cap);
  assert.deepEqual(listVersions(storage, 'A').rows.map((r) => r.at), [T + 2]);
  assert.deepEqual(listVersions(storage, 'B').rows.map((r) => r.at), [T + 1]);
});
