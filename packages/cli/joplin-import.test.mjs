import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { isJoplin, readJoplinItem } from './joplin-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-joplin-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
// A 1x1 PNG.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const id = (c) => c.repeat(32);
const [BOOK, TRIP, PACK, TAG, LINK, PIC] = ['b', 'c', 'd', 'e', 'f', 'a'].map(id);
const times = 'created_time: 2024-01-15T09:30:00.000Z\nupdated_time: 2024-01-16T09:30:00.123Z';

const raw = path.join(tmp, 'raw');
fs.mkdirSync(path.join(raw, 'resources'), { recursive: true });
const item = (itemId, text, props) => fs.writeFileSync(path.join(raw, `${itemId}.md`), `${text}${text ? '\n\n' : ''}id: ${itemId}\n${props}`);
item(BOOK, 'Travel Plans', `parent_id: \n${times}\ntype_: 2`);
item(TRIP, `Trip ideas\n\nFerry at **noon**.\n\n![map](:/${PIC})\n\nSee [the list](:/${PACK}).`, `parent_id: ${BOOK}\n${times}\nis_conflict: 0\nmarkup_language: 1\ntype_: 1`);
item(PACK, '\n\nPack light and early', `parent_id: ${BOOK}\n${times}\ntype_: 1`);
item(TAG, 'Summer', `${times}\ntype_: 5`);
item(LINK, '', `note_id: ${TRIP}\ntag_id: ${TAG}\n${times}\ntype_: 6`);
item(PIC, 'map.png', `mime: image/png\nfilename: \nfile_extension: png\n${times}\ntype_: 4`);
fs.writeFileSync(path.join(raw, 'resources', `${PIC}.png`), png);

test('a Joplin RAW folder is recognised by its trailers; a folder of plain Markdown is not', () => {
  assert.equal(isJoplin(raw), true);
  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  fs.writeFileSync(path.join(plain, 'a.md'), '# A\n\nid: x\n');
  assert.equal(isJoplin(plain), false);
});

test('import writes each note under its notebook with tags, dates, its PNG beside it and the note link rewritten', () => {
  const out = path.join(tmp, 'out');
  const got = run(['import', raw, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  assert.deepEqual(JSON.parse(got.stdout).files.map((f) => path.relative(out, f.output)).sort(), [path.join('travel-plans', 'pack-light-and-early.json'), path.join('travel-plans', 'trip-ideas.json')]);
  assert.deepEqual(fs.readdirSync(out), ['travel-plans']);

  const trip = json(path.join(out, 'travel-plans', 'trip-ideas.json'));
  assert.equal(trip.title, 'Trip ideas');
  assert.deepEqual(trip.meta, { tags: ['Summer'], date: '2024-01-15T09:30:00Z', updated: '2024-01-16T09:30:00.123Z' });
  assert.equal(trip.blocks[0].type, 'paragraph');
  assert.deepEqual(trip.blocks[1], { type: 'image', src: './trip-ideas-files/map.png', alt: 'map' });
  assert.deepEqual(fs.readFileSync(path.join(out, 'travel-plans', 'trip-ideas-files', 'map.png')), png);
  const link = trip.blocks[2].content.find((n) => n.type === 'link');
  assert.equal(link.href, './pack-light-and-early.json');

  const pack = json(path.join(out, 'travel-plans', 'pack-light-and-early.json'));
  assert.equal(pack.title, undefined);
  assert.equal(pack.meta.tags, undefined);
  assert.deepEqual(pack.blocks, [{ type: 'paragraph', content: [{ type: 'text', value: 'Pack light and early' }] }]);

  for (const doc of [trip, pack]) assert.doesNotMatch(JSON.stringify(doc.blocks), /parent_id|type_|created_time|:\//);
  for (const name of ['trip-ideas.json', 'pack-light-and-early.json']) assert.equal(run(['validate', path.join(out, 'travel-plans', name)]).status, 0, name);
});

test('a note with a 1 MB metadata trailer is cut by the meter under 1 s', () => {
  const text = `Huge\n\nbody\n\n${'a:\n'.repeat(350_000)}id: ${TRIP}\ntype_: 1`;
  const got = underBudget(1000, () => readJoplinItem(text));
  assert.equal(got.skip?.code, 'import_work_spent');
});
