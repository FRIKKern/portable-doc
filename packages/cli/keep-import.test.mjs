import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { isKeep, readKeepNote } from './keep-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-keep-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
// A 1x1 PNG.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const stamps = { createdTimestampUsec: 1705311000000000, userEditedTimestampUsec: 1705397400123456 };
const base = { color: 'DEFAULT', isTrashed: false, isPinned: false, isArchived: false, ...stamps };

const keep = path.join(tmp, 'Keep');
fs.mkdirSync(keep);
const note = (name, body) => fs.writeFileSync(path.join(keep, name), JSON.stringify({ ...base, ...body }));
note('Trip.json', { title: 'Trip ideas', isPinned: true, textContent: 'Ferry times at https://ferry.example/times.\nBook early.\n\nPack light', labels: [{ name: 'Travel' }] });
note('Shopping.json', { title: 'Shopping', isArchived: true, listContent: [{ text: 'Milk', isChecked: true }, { text: 'Bread', isChecked: false }] });
note('Photo.json', { title: '', textContent: 'Sunset over the bay tonight', attachments: [{ filePath: 'abc123.png', mimetype: 'image/png' }] });
note('Old.json', { title: 'Old note', isTrashed: true, textContent: 'gone' });
fs.writeFileSync(path.join(keep, 'abc123.png'), png);
fs.writeFileSync(path.join(keep, 'Trip.html'), '<html><body>Trip ideas</body></html>');

test('a Keep folder is recognised by its keys; a folder of other JSON is not', () => {
  assert.equal(isKeep(keep), true);
  const other = path.join(tmp, 'other');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'a.json'), '{"type":"doc","blocks":[]}');
  assert.equal(isKeep(other), false);
});

test('import reads three Keep notes into docs and skips the trashed one with a notice', () => {
  const out = path.join(tmp, 'out');
  const got = run(['import', keep, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  assert.deepEqual(report.files.map((f) => path.basename(f.output)).sort(), ['shopping.json', 'sunset-over-the-bay-tonight.json', 'trip-ideas.json']);
  assert.ok(report.notices.some((n) => n.code === 'keep_note_trashed' && n.path === 'Old.json'));

  const trip = json(path.join(out, 'trip-ideas.json'));
  assert.equal(trip.title, 'Trip ideas');
  assert.deepEqual(trip.meta, { tags: ['Travel'], date: '2024-01-15T09:30:00Z', updated: '2024-01-16T09:30:00.123Z', pinned: true });
  assert.deepEqual(trip.blocks[0].content, [
    { type: 'text', value: 'Ferry times at ' },
    { type: 'link', href: 'https://ferry.example/times', children: [{ type: 'text', value: 'https://ferry.example/times' }] },
    { type: 'text', value: '.\nBook early.' },
  ]);
  assert.deepEqual(trip.blocks[1], { type: 'paragraph', content: [{ type: 'text', value: 'Pack light' }] });

  const shopping = json(path.join(out, 'shopping.json'));
  assert.equal(shopping.meta.archived, true);
  const items = [{ content: [{ type: 'text', value: 'Milk' }], checked: true }, { content: [{ type: 'text', value: 'Bread' }], checked: false }];
  assert.deepEqual(shopping.blocks, [{ type: 'list', ordered: false, task: true, items }]);

  const photo = json(path.join(out, 'sunset-over-the-bay-tonight.json'));
  assert.equal(photo.title, undefined);
  assert.deepEqual(photo.blocks.at(-1), { type: 'image', src: './sunset-over-the-bay-tonight-files/abc123.png', alt: 'abc123.png' });
  assert.deepEqual(fs.readFileSync(path.join(out, 'sunset-over-the-bay-tonight-files', 'abc123.png')), png);

  for (const name of fs.readdirSync(out).filter((n) => n.endsWith('.json'))) assert.equal(run(['validate', path.join(out, name)]).status, 0, name);
});

test('an attachment named outside the folder is not read', () => {
  const evil = path.join(tmp, 'evil');
  fs.mkdirSync(evil);
  fs.writeFileSync(path.join(evil, 'n.json'), JSON.stringify({ ...base, title: 'N', textContent: 'x', attachments: [{ filePath: '../Keep/abc123.png', mimetype: 'image/png' }] }));
  const out = path.join(tmp, 'evil-out');
  const report = JSON.parse(run(['import', evil, '-o', out, '--json']).stdout);
  assert.ok(report.files[0].notices.some((n) => n.code === 'keep_attachment_outside'));
  assert.equal(fs.existsSync(path.join(out, 'n-files')), false);
});

test('a note of 100,000 list items is cut by the meter under 1 s, every word kept', () => {
  const items = Array.from({ length: 100_000 }, (_, i) => ({ text: `item ${String(i).padStart(6, '0')} of a very long hostile checklist`, isChecked: i % 2 === 0 }));
  const text = JSON.stringify({ ...base, title: 'Huge', listContent: items });
  const got = underBudget(1000, () => readKeepNote(text));
  const cut = got.notices.find((n) => n.code === 'import_work_spent');
  assert.ok(cut, 'the meter cut the list');
  const kept = got.blocks[0].items.length;
  assert.ok(kept > 0 && kept < 100_000);
  assert.equal(cut.lines, 100_000 - kept);
  assert.match(got.blocks.at(-1).content[0].value, /^item \d{6} .* item 099999 of a very long hostile checklist$/);
});
