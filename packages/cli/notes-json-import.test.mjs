// SPDX-License-Identifier: Apache-2.0
// import notes.json -o folder: a Simplenote export or a Standard Notes backup, one doc per active note with
// its title, tags, pinned state and dates; trashed notes left out, encrypted items refused, cut under 1 s.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { NOTES_ENCRYPTED_REFUSED, NOTES_TRASHED_LEFT_OUT, isNotesJson, readNotes } from './notes-json-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-notes-json-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const t = (value) => ({ type: 'text', value });
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const SIMPLENOTE = {
  activeNotes: [
    { id: 'a1', content: 'Groceries\n\n- milk\n- eggs', creationDate: '2023-11-14T22:13:20.000Z', lastModified: '2023-11-15T08:00:00.000Z', tags: [], markdown: true },
    { id: 'a2', content: 'Call the bank\r\nAbout the loan.', creationDate: '2024-02-01T10:00:00.000Z', lastModified: '2024-02-02T10:00:00.000Z', tags: ['work', 'calls'], pinned: true },
  ],
  trashedNotes: [{ id: 't1', content: 'Old list\ngone', creationDate: '2020-01-01T00:00:00.000Z', lastModified: '2020-01-01T00:00:00.000Z', tags: [] }],
};

const STANDARD = {
  version: '004',
  items: [
    {
      uuid: 'n1',
      content_type: 'Note',
      created_at: '2024-01-02T03:04:05.000Z',
      updated_at: '2024-01-03T00:00:00.000Z',
      content: { title: 'Reading list', text: 'Two books:\n\n- Dune\n- Emma', references: [], appData: { 'org.standardnotes.sn': { pinned: true } } },
    },
    { uuid: 'g1', content_type: 'Tag', content: { title: 'books', references: [{ uuid: 'n1', content_type: 'Note' }] } },
    { uuid: 'n2', content_type: 'Note', content: '004:bm9uY2U:Y2lwaGVy:YXV0aA', enc_item_key: '004:a2V5:a2V5:YXV0aA', created_at: '2024-01-04T00:00:00.000Z' },
    { uuid: 'k1', content_type: 'SN|ItemsKey', content: { version: '004' } },
  ],
};

test('a Simplenote notes.json reads its two active notes as docs with titles, tags, pinned and dates; the trashed one is counted', () => {
  const { docs, notices } = readNotes(JSON.stringify(SIMPLENOTE));
  assert.deepEqual(
    docs.map((d) => d.name),
    ['groceries', 'call-the-bank'],
  );
  const [groceries, bank] = docs.map((d) => d.doc);
  for (const doc of [groceries, bank]) assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.equal(groceries.title, 'Groceries');
  assert.deepEqual(groceries.meta, { date: '2023-11-14T22:13:20Z', updated: '2023-11-15T08:00:00Z' });
  assert.deepEqual(groceries.blocks, [{ type: 'list', ordered: false, items: [[t('milk')], [t('eggs')]] }]);
  assert.equal(bank.title, 'Call the bank');
  assert.deepEqual(bank.meta, { tags: ['work', 'calls'], pinned: true, date: '2024-02-01T10:00:00Z', updated: '2024-02-02T10:00:00Z' });
  assert.deepEqual(bank.blocks, [{ type: 'paragraph', content: [t('About the loan.')] }]);
  assert.deepEqual(
    notices.map((n) => [n.code, n.count]),
    [[NOTES_TRASHED_LEFT_OUT, 1]],
  );
});

test('a first line that is Markdown is no title: the whole note reads as Markdown', () => {
  const { docs } = readNotes(JSON.stringify({ activeNotes: [{ content: '# Plans\n\nSoon.' }] }));
  assert.equal(docs[0].name, 'plans');
  assert.equal(docs[0].doc.title, undefined);
  assert.equal(docs[0].doc.blocks[0].type, 'heading');
});

test('a Standard Notes backup imports its note with its tag, pinned and dates, and refuses the encrypted item', () => {
  const { docs, notices } = readNotes(JSON.stringify(STANDARD));
  assert.equal(docs.length, 1);
  const { name, doc } = docs[0];
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.equal(name, 'reading-list');
  assert.equal(doc.title, 'Reading list');
  assert.deepEqual(doc.meta, { tags: ['books'], pinned: true, date: '2024-01-02T03:04:05Z', updated: '2024-01-03T00:00:00Z' });
  assert.deepEqual(doc.blocks[1], { type: 'list', ordered: false, items: [[t('Dune')], [t('Emma')]] });
  assert.deepEqual(
    notices.map((n) => [n.code, n.count]),
    [[NOTES_ENCRYPTED_REFUSED, 1]],
  );
  // A backup whose every note is encrypted is refused whole, plainly: nothing is decrypted.
  const locked = readNotes(JSON.stringify({ version: '004', items: [STANDARD.items[2]] }));
  assert.match(locked.error.message, /encrypted or protected/);
});

test('isNotesJson tells an export from a doc; import notes.json -o folder writes one doc per note, a clash -2', () => {
  const file = path.join(tmp, 'notes.json');
  fs.writeFileSync(file, JSON.stringify({ ...SIMPLENOTE, activeNotes: [...SIMPLENOTE.activeNotes, { content: 'Groceries\nagain' }] }));
  const backup = path.join(tmp, 'backup.json');
  fs.writeFileSync(backup, JSON.stringify(STANDARD));
  const doc = path.join(tmp, 'doc.json');
  fs.writeFileSync(doc, JSON.stringify({ title: 'A doc', blocks: [] }));
  assert.equal(isNotesJson(file), true);
  assert.equal(isNotesJson(backup), true);
  assert.equal(isNotesJson(doc), false);
  assert.equal(isNotesJson(path.join(tmp, 'none.json')), false);

  const out = path.join(tmp, 'out');
  const done = run(['import', file, '-o', out]);
  assert.equal(done.status, 0, done.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['call-the-bank.json', 'groceries-2.json', 'groceries.json']);
  assert.equal(json(path.join(out, 'call-the-bank.json')).meta.pinned, true);
  assert.match(done.stderr, /notes_trashed_left_out/);

  const sn = run(['import', backup, '-o', path.join(tmp, 'sn')]);
  assert.equal(sn.status, 0, sn.stderr);
  assert.match(sn.stderr, /notes_encrypted_refused/);

  const usage = run(['import', file]);
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /needs -o naming a folder/);
});

test('100,000 notes are cut by the work meter under 1 s', () => {
  const many = JSON.stringify({ activeNotes: Array.from({ length: 100_000 }, (_, i) => ({ content: `Note ${i}\nbody`, tags: ['x'] })) });
  const got = underBudget(1000, () => readNotes(many, { budget: 200_000 }));
  assert.ok(got.docs.length > 0 && got.docs.length < 100_000, String(got.docs.length));
  assert.ok(got.notices.some((n) => n.code === 'import_work_spent'), JSON.stringify(got.notices));
  assert.ok(got.notices.some((n) => n.code === 'notes_left_out'), 'past MAX_NOTES the rest is left out');
});
