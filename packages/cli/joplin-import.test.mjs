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
const [BOOK, PACKING, PLAN, TAG, LINK, MAP] = ['a', 'b', 'c', 'd', 'e', 'f'].map(id);
const times = 'created_time: 2024-01-15T09:30:00.000Z\nupdated_time: 2024-01-16T09:30:00.123Z';

const raw = path.join(tmp, 'raw');
fs.mkdirSync(path.join(raw, 'resources'), { recursive: true });
const item = (itemId, text) => fs.writeFileSync(path.join(raw, `${itemId}.md`), text);
item(BOOK, `Travel\n\nid: ${BOOK}\nparent_id: \n${times}\nencryption_applied: 0\ntype_: 2`);
item(PACKING, `Packing list\n\nBring the map:\n\n![map](:/${MAP})\n\nSee [the plan](:/${PLAN}) too.\n\nid: ${PACKING}\nparent_id: ${BOOK}\n${times}\nis_todo: 0\nmarkup_language: 1\nencryption_applied: 0\ntype_: 1`);
item(PLAN, `Plan\n\nDay one: the ferry.\n\nid: ${PLAN}\nparent_id: ${BOOK}\n${times}\nencryption_applied: 0\ntype_: 1`);
item(TAG, `trips\n\nid: ${TAG}\n${times}\nencryption_applied: 0\ntype_: 5`);
item(LINK, `id: ${LINK}\nnote_id: ${PACKING}\ntag_id: ${TAG}\n${times}\nencryption_applied: 0\ntype_: 6`);
item(MAP, `map.png\n\nid: ${MAP}\nmime: image/png\nfilename: \n${times}\nfile_extension: png\nencryption_applied: 0\ntype_: 4`);
fs.writeFileSync(path.join(raw, 'resources', `${MAP}.png`), png);

test('a Joplin RAW folder is recognised by its trailers; a folder of plain notes is not', () => {
  assert.equal(isJoplin(raw), true);
  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  fs.writeFileSync(path.join(plain, 'a.md'), '# A note\n\nid: not a trailer\n');
  assert.equal(isJoplin(plain), false);
});

test('an item reads as its title, body and trailer', () => {
  const got = readJoplinItem(fs.readFileSync(path.join(raw, `${PLAN}.md`), 'utf8'));
  assert.equal(got.title, 'Plan');
  assert.equal(got.body, 'Day one: the ferry.');
  assert.equal(got.props.parent_id, BOOK);
  assert.equal(got.props.type_, '1');
});

test('import writes one doc per note under its notebook, with tags, dates, the PNG beside and the note link rewritten', () => {
  const out = path.join(tmp, 'out');
  const got = run(['import', raw, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  assert.deepEqual(report.files.map((f) => path.relative(out, f.output).split(path.sep).join('/')).sort(), ['travel/packing-list.json', 'travel/plan.json']);
  assert.deepEqual(fs.readdirSync(out), ['travel']);

  const packing = json(path.join(out, 'travel', 'packing-list.json'));
  assert.equal(packing.title, 'Packing list');
  assert.deepEqual(packing.meta, { tags: ['trips'], date: '2024-01-15T09:30:00Z', updated: '2024-01-16T09:30:00.123Z' });
  const said = JSON.stringify(packing.blocks);
  assert.ok(said.includes('"./packing-list-files/map.png"'), said);
  assert.ok(said.includes('"./plan.json"'), said);
  assert.deepEqual(fs.readFileSync(path.join(out, 'travel', 'packing-list-files', 'map.png')), png);

  const plan = json(path.join(out, 'travel', 'plan.json'));
  assert.equal(plan.title, 'Plan');
  assert.equal(plan.meta.tags, undefined);
  for (const doc of [packing, plan]) {
    const text = JSON.stringify(doc.blocks);
    for (const word of ['type_', 'parent_id', 'created_time', 'encryption_applied', ':/']) assert.ok(!text.includes(word), `${word} left in ${text}`);
  }
  for (const name of ['packing-list.json', 'plan.json']) assert.equal(run(['validate', path.join(out, 'travel', name)]).status, 0, name);
});

test('a note with a 1 MB metadata trailer is cut by the meter in under a second', () => {
  const trailer = 'k: v\n'.repeat(200_000);
  const text = `Huge\n\nbody\n\n${trailer}id: ${PLAN}\ntype_: 1\n`;
  assert.ok(text.length > 1_000_000);
  const got = underBudget(1000, () => readJoplinItem(text, { budget: 200_000 }));
  assert.equal(got.skip.code, 'import_work_spent');
});
