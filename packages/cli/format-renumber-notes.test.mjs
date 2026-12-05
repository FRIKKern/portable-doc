// SPDX-License-Identifier: Apache-2.0
// format --renumber-notes: markers [3], [1], [5] in reading order become [1], [2], [3], the notes reordered to
// match; a note cited twice keeps one number; a note nothing cites is removed and named on stderr; --check exits 1
// before and 0 after; meta.renumberNotes does it with no flag; and the result is the lsp's Add footnote here.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { renumberNotes } from './footnote-renumber.js';
import { main } from './index.js';
import { footnoteActions } from './lsp-add-footnote.js';
import { jsonText } from './shared.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-format-renumber-notes-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const put = (name, doc) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
  return file;
};
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const p = (id, value) => ({ type: 'paragraph', id, content: [{ type: 'text', value }] });
const texts = (doc) => doc.blocks.filter((b) => b.type === 'paragraph').map((b) => b.content[0].value);
const notesOf = (doc) => doc.blocks.find((b) => b.type === 'footnote')?.notes;

// Five notes; the text cites [3], [1], [5], then [3] again; notes 2 and 4 are cited by nothing.
const essay = (meta) => ({
  title: 'Tides',
  ...(meta ? { meta } : {}),
  blocks: [
    p('a', 'The harbour floods twice a day[3].'),
    p('b', 'Spring tides run high[1] and neap tides low[5].'),
    p('c', 'As said before[3], the moon leads.'),
    {
      type: 'footnote',
      id: 'notes',
      notes: [
        { id: 'n1', text: 'Tide tables, 2024.' },
        { id: 'n2', text: 'An early draft.' },
        { id: 'n3', text: 'Harbour log.', marks: ['em'] },
        { id: 'n4', text: 'See above.' },
        { id: 'n5', text: 'Pilot notes.' },
      ],
    },
  ],
});
const RENUMBERED = ['The harbour floods twice a day[1].', 'Spring tides run high[2] and neap tides low[3].', 'As said before[1], the moon leads.'];
const NOTES = [
  { id: 'n3', text: 'Harbour log.', marks: ['em'] },
  { id: 'n1', text: 'Tide tables, 2024.' },
  { id: 'n5', text: 'Pilot notes.' },
];

test('renumberNotes: [3], [1], [5] read as [1], [2], [3], [3] cited twice keeps one number, uncited notes go', () => {
  const doc = essay();
  const { moved, dropped } = renumberNotes(doc);
  assert.deepEqual(texts(doc), RENUMBERED);
  assert.deepEqual(notesOf(doc), NOTES, 'notes reordered, their ids, text and marks kept');
  assert.deepEqual(moved, [[3, 1], [1, 2], [5, 3]]);
  assert.deepEqual(dropped.map((d) => d.n), [2, 4]);
  assert.deepEqual(renumberNotes(doc), { moved: [], dropped: [] }, 'a second run changes nothing');
});

test('format --check --renumber-notes exits 1 naming the changes, --write renumbers and names removed notes on stderr, then --check exits 0', async () => {
  const file = put('essay.json', essay());
  const before = await call(['format', file, '--check', '--renumber-notes']);
  assert.equal(before.status, 1);
  assert.match(before.stdout, /essay\.json: notes would be renumbered\n {2}\[3\] -> \[1\]\n {2}\[1\] -> \[2\]\n {2}\[5\] -> \[3\]\n/);
  assert.match(before.stdout, /note 2 removed, as no marker cites it: An early draft\./);
  assert.deepEqual(read(file), essay(), '--check changes nothing');
  const written = await call(['format', file, '--write', '--renumber-notes']);
  assert.equal(written.status, 0, written.stderr);
  assert.match(written.stdout, /essay\.json: formatted\n {2}\[3\] -> \[1\]/);
  assert.match(written.stderr, /essay\.json: note 2 removed, as no marker cites it: An early draft\.\n/);
  assert.match(written.stderr, /essay\.json: note 4 removed, as no marker cites it: See above\.\n/);
  assert.deepEqual(texts(read(file)), RENUMBERED);
  assert.deepEqual(notesOf(read(file)), NOTES);
  const again = await call(['format', file, '--check', '--renumber-notes']);
  assert.equal(again.status, 0, again.stdout);
  assert.equal(again.stdout, '');
});

test('without the flag notes are left as they are; meta.renumberNotes true renumbers with no flag', async () => {
  const plain = put('plain.json', essay());
  assert.equal((await call(['format', plain, '--check'])).status, 0);
  const printed = await call(['format', plain]);
  assert.deepEqual(JSON.parse(printed.stdout), essay());
  const own = put('own.json', essay({ renumberNotes: true }));
  assert.equal((await call(['format', own, '--check'])).status, 1);
  const shown = await call(['format', own]);
  assert.deepEqual(texts(JSON.parse(shown.stdout)), RENUMBERED);
  assert.match(shown.stderr, /own\.json: note 4 removed/);
});

test('the result equals the lsp\'s Add footnote here for the same doc', () => {
  const doc = {
    title: 'Tides',
    blocks: [p('a', 'Alpha[1] beta gamma[2].'), { type: 'footnote', notes: [{ text: 'one' }, { text: 'two' }] }],
  };
  const text = jsonText(doc);
  const offset = text.indexOf('beta') + 'beta'.length;
  const lines = text.slice(0, offset).split('\n');
  const uri = 'file:///tmp/tides.json';
  const actions = footnoteActions(text, { textDocument: { uri }, range: { start: { line: lines.length - 1, character: lines.at(-1).length } }, context: {} });
  const add = actions.find((a) => a.title === 'Add footnote here');
  assert.ok(add, 'the lsp offers Add footnote here');
  const lsp = JSON.parse(add.edit.changes[uri][0].newText);
  // The same note typed by hand as the third, its marker between [1] and [2], then renumbered.
  const typed = {
    title: 'Tides',
    blocks: [p('a', 'Alpha[1] beta[3] gamma[2].'), { type: 'footnote', notes: [{ text: 'one' }, { text: 'two' }, { text: '…' }] }],
  };
  renumberNotes(typed);
  assert.deepEqual(typed, lsp);
  assert.deepEqual(texts(lsp), ['Alpha[1] beta[2] gamma[3].']);
});
