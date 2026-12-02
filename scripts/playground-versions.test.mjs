// The playground's Versions panel keeps snapshots of the doc in browser storage (versions.js): one on
// each download and share link, at most 30 per title, the store capped with the oldest dropped first,
// Restore one change in the editor, and a store that refuses turns the panel into its note.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replaceRange } from './playground/editing.js';
import { MAX_DOC_BYTES } from './playground/share.js';
import { editSnapshotDue, EDIT_SNAPSHOT_MS, keepVersion, MAX_VERSIONS, readVersions, restoreText, VERSIONS_KEY, versionRows } from './playground/versions.js';

const memory = () => {
  const held = {};
  return { held, getItem: (key) => (key in held ? held[key] : null), setItem: (key, value) => void (held[key] = String(value)) };
};
const refusing = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
const docText = (title, n) => JSON.stringify({ title, blocks: Array.from({ length: n }, (_, i) => ({ type: 'paragraph', text: `line ${i} of ${title}` })) }, null, 2);

test('a download and a share make two snapshots, listed newest first with their change in blocks', () => {
  const storage = memory();
  assert.deepEqual(keepVersion(storage, docText('Notes', 1), 1000), { kept: true, title: 'Notes' }, 'the download');
  assert.deepEqual(keepVersion(storage, docText('Notes', 3), 2000), { kept: true, title: 'Notes' }, 'the share link');
  assert.deepEqual(keepVersion(storage, docText('Notes', 3), 3000), { kept: false }, 'the same doc again keeps nothing new');
  const rows = versionRows(readVersions(storage).all, 'Notes');
  assert.deepEqual(rows.map((r) => [r.at, r.blocks, r.change]), [[2000, 3, '+2 blocks'], [1000, 1, 'first kept']]);
  assert.ok(rows[0].words > 0);
  assert.deepEqual(keepVersion(storage, '{ "blocks": [', 4000), { kept: false }, 'JSON that does not parse is not kept');
  assert.deepEqual(keepVersion(storage, 'a'.repeat(MAX_DOC_BYTES + 1), 4000), { kept: false }, 'a doc over the size limit is not kept');
});

test('the 31st snapshot of a title drops the first', () => {
  const storage = memory();
  for (let i = 1; i <= MAX_VERSIONS + 1; i++) keepVersion(storage, docText('Long', i), i);
  const list = readVersions(storage).all.Long;
  assert.equal(list.length, MAX_VERSIONS);
  assert.equal(list[0].at, 2, 'the first is gone');
  assert.equal(list.at(-1).at, MAX_VERSIONS + 1);
});

test('the store cap drops the oldest snapshot of any title first', () => {
  const storage = memory();
  keepVersion(storage, docText('Old', 20), 1);
  keepVersion(storage, docText('New', 20), 2);
  const both = storage.held[VERSIONS_KEY].length;
  keepVersion(storage, docText('New', 21), 3, both + 100);
  const all = readVersions(storage).all;
  assert.equal(all.Old, undefined, 'the oldest, under another title, is dropped');
  assert.deepEqual(all.New.map((v) => v.at), [2, 3]);
  assert.ok(storage.held[VERSIONS_KEY].length <= both + 100);
});

test('Restore gives back the stored doc as one change in the editor', () => {
  const storage = memory();
  const stored = docText('Draft', 2);
  keepVersion(storage, stored, 1);
  const [row] = versionRows(readVersions(storage).all, 'Draft');
  assert.deepEqual(JSON.parse(restoreText(row.json)), JSON.parse(stored));
  const edits = [];
  const area = {
    value: docText('Draft', 5),
    selectionStart: 0,
    selectionEnd: 0,
    focus() {},
    setSelectionRange(start, end) { Object.assign(this, { selectionStart: start, selectionEnd: end }); },
    setRangeText(text, start, end) { edits.push(text); this.value = this.value.slice(0, start) + text + this.value.slice(end); },
    dispatchEvent() {},
  };
  globalThis.document = { activeElement: null, execCommand: () => false };
  try {
    replaceRange(area, 0, area.value.length, restoreText(row.json));
  } finally {
    delete globalThis.document;
  }
  assert.equal(edits.length, 1, 'one change, so one Undo takes it back');
  assert.deepEqual(JSON.parse(area.value), JSON.parse(stored));
});

test('a store that throws on write, or none, leaves the panel hidden with its note', () => {
  const refused = keepVersion(refusing, docText('Notes', 1), 1);
  assert.match(refused.note, /Versions are off/);
  assert.match(readVersions(null).note, /Versions are off/);
  assert.match(readVersions({ getItem: () => { throw new Error('SecurityError'); } }).note, /Versions are off/);
});

test('edits make a snapshot due after ten minutes', () => {
  assert.equal(editSnapshotDue(null, 10 ** 9), false, 'no edits, nothing due');
  assert.equal(editSnapshotDue(0, EDIT_SNAPSHOT_MS - 1), false);
  assert.equal(editSnapshotDue(0, EDIT_SNAPSHOT_MS), true);
});
