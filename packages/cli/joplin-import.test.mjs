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
const id = (n) => String(n).repeat(32);
const [BOOK, TRIP, PACK, TAG, LINKED, PIC] = [1, 2, 3, 4, 5, 6].map(id);
const stamps = 'created_time: 2024-01-15T09:30:00.000Z\nupdated_time: 2024-01-16T09:30:00.123Z';

const raw = path.join(tmp, 'raw');
fs.mkdirSync(path.join(raw, 'resources'), { recursive: true });
const item = (key, text) => fs.writeFileSync(path.join(raw, `${key}.md`), text);
item(BOOK, `Holiday Plans\n\nid: ${BOOK}\nparent_id: \n${stamps}\ntype_: 2`);
item(TRIP, `Trip ideas\n\nTake the ferry.\n\n![Beach](:/${PIC})\n\nSee [packing](:/${PACK}).\n\nid: ${TRIP}\nparent_id: ${BOOK}\n${stamps}\nis_todo: 0\nsource_url: \nmarkup_language: 1\ntype_: 1`);
item(PACK, `Packing list\n\n- Hat\n- Towel\n\nid: ${PACK}\nparent_id: ${BOOK}\n${stamps}\ntype_: 1`);
item(TAG, `Travel\n\nid: ${TAG}\n${stamps}\ntype_: 5`);
item(LINKED, `id: ${LINKED}\nnote_id: ${TRIP}\ntag_id: ${TAG}\n${stamps}\ntype_: 6`);
item(PIC, `beach.png\n\nid: ${PIC}\nmime: image/png\nfilename: \nfile_extension: png\n${stamps}\ntype_: 4`);
fs.writeFileSync(path.join(raw, 'resources', `${PIC}.png`), png);

test('a Joplin RAW folder is recognised by its trailers; a folder of plain Markdown is not', () => {
  assert.equal(isJoplin(raw), true);
  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  fs.writeFileSync(path.join(plain, 'a.md'), '# A\n\nid: not a Joplin id\n');
  assert.equal(isJoplin(plain), false);
});

test('import writes one doc per note under its notebook, with tags, dates, the PNG beside and the note link rewritten', () => {
  const out = path.join(tmp, 'out');
  const got = run(['import', raw, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  assert.deepEqual(report.files.map((f) => path.relative(out, f.output)).sort(), [path.join('holiday-plans', 'packing-list.json'), path.join('holiday-plans', 'trip-ideas.json')]);

  const trip = json(path.join(out, 'holiday-plans', 'trip-ideas.json'));
  assert.equal(trip.title, 'Trip ideas');
  assert.deepEqual(trip.meta, { tags: ['Travel'], date: '2024-01-15T09:30:00Z', updated: '2024-01-16T09:30:00.123Z' });
  const image = trip.blocks.find((b) => b.type === 'image') ?? trip.blocks.flatMap((b) => b.content ?? []).find((c) => c.type === 'image');
  assert.equal(image.src, './trip-ideas-files/beach.png');
  assert.deepEqual(fs.readFileSync(path.join(out, 'holiday-plans', 'trip-ideas-files', 'beach.png')), png);
  assert.match(JSON.stringify(trip.blocks), /"href":"\.\/packing-list\.json"/);

  const packing = json(path.join(out, 'holiday-plans', 'packing-list.json'));
  assert.equal(packing.title, 'Packing list');
  assert.equal(packing.meta.tags, undefined);
  assert.equal(packing.blocks[0].type, 'list');

  for (const doc of [trip, packing]) assert.doesNotMatch(JSON.stringify(doc.blocks), /type_|parent_id|created_time|:\/[0-9a-f]{32}/);
  for (const f of report.files) assert.equal(run(['validate', f.output]).status, 0, f.output);
});

test('a note with no title is named for its first words', () => {
  const bare = path.join(tmp, 'bare');
  fs.mkdirSync(bare);
  fs.writeFileSync(path.join(bare, `${id(7)}.md`), `\n\nSunset over the bay tonight\n\nid: ${id(7)}\nparent_id: \ntype_: 1`);
  const out = path.join(tmp, 'bare-out');
  assert.equal(run(['import', bare, '-o', out]).status, 0);
  const doc = json(path.join(out, 'sunset-over-the-bay-tonight.json'));
  assert.equal(doc.title, undefined);
  assert.equal(doc.blocks[0].content[0].value, 'Sunset over the bay tonight');
});

test('a note with a 1 MB metadata trailer is cut by the meter under 1 s', () => {
  const trailer = Array.from({ length: 1 << 17 }, (_, i) => `k${i}: v`).join('\n');
  const text = `Huge\n\nBody\n\nid: ${id(8)}\n${trailer}\ntype_: 1`;
  assert.ok(trailer.length > 1 << 20);
  const got = underBudget(1000, () => readJoplinItem(text, { budget: 2_000_000 }));
  assert.equal(got.skip?.code, 'import_work_spent');
  // Under the default budget the same trailer is read whole, still under 1 s.
  assert.equal(underBudget(1000, () => readJoplinItem(text)).body, 'Body');
});

test('a resources/ folder that links outside the export copies no outside file and tells joplin_resource_missing', () => {
  const linked = path.join(tmp, 'linked');
  const outside = path.join(tmp, 'outside');
  fs.mkdirSync(linked);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, `${PIC}.png`), png);
  fs.symlinkSync(outside, path.join(linked, 'resources'), 'dir');
  fs.writeFileSync(path.join(linked, `${TRIP}.md`), `Trip ideas\n\n![Beach](:/${PIC})\n\nid: ${TRIP}\nparent_id: \ntype_: 1`);
  fs.writeFileSync(path.join(linked, `${PIC}.md`), `beach.png\n\nid: ${PIC}\nmime: image/png\nfile_extension: png\ntype_: 4`);
  const out = path.join(tmp, 'linked-out');
  const got = run(['import', linked, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  const codes = [...report.notices, ...report.files.flatMap((f) => f.notices)].map((n) => n.code);
  assert.ok(codes.includes('joplin_resource_missing'), codes.join());
  assert.equal(fs.existsSync(path.join(out, 'trip-ideas-files')), false);
});

// A Joplin export at `name` with the TRIP note linking PIC, and `place(folder, outside)` setting up resources/; the
// import's notices as { code, fix } and the files it wrote under the output folder.
const exported = (name, place) => {
  const folder = path.join(tmp, name);
  const outside = path.join(tmp, `${name}-outside`);
  fs.mkdirSync(folder);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, `${PIC}.png`), png);
  place(folder, outside);
  fs.writeFileSync(path.join(folder, `${TRIP}.md`), `Trip ideas\n\n![Beach](:/${PIC})\n\nid: ${TRIP}\nparent_id: \ntype_: 1`);
  fs.writeFileSync(path.join(folder, `${PIC}.md`), `beach.png\n\nid: ${PIC}\nmime: image/png\nfile_extension: png\ntype_: 4`);
  const out = path.join(tmp, `${name}-out`);
  const got = run(['import', folder, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  const notices = [...report.notices, ...report.files.flatMap((f) => f.notices)];
  return { notices, wrote: fs.readdirSync(out, { recursive: true }).sort() };
};

test('a resources/ file that links to a file outside the export is not copied', () => {
  const { notices, wrote } = exported('file-link', (folder, outside) => {
    fs.mkdirSync(path.join(folder, 'resources'));
    fs.symlinkSync(path.join(outside, `${PIC}.png`), path.join(folder, 'resources', `${PIC}.png`));
  });
  const missing = notices.find((n) => n.code === 'joplin_resource_missing');
  assert.ok(missing, notices.map((n) => n.code).join());
  assert.match(missing.fix, /outside the export/);
  assert.deepEqual(wrote, ['trip-ideas.json']);
});

test('a resources/ folder linked through .. to a folder outside the export copies nothing', () => {
  const { notices, wrote } = exported('dotdot-link', (folder) => fs.symlinkSync('../dotdot-link-outside', path.join(folder, 'resources'), 'dir'));
  assert.ok(notices.some((n) => n.code === 'joplin_resource_missing' && /outside the export/.test(n.fix)), notices.map((n) => n.code).join());
  assert.deepEqual(wrote, ['trip-ideas.json']);
});

test('a resources/ file hard-linked to a file outside the export is not copied', () => {
  const { notices, wrote } = exported('hard-link', (folder, outside) => {
    fs.mkdirSync(path.join(folder, 'resources'));
    fs.linkSync(path.join(outside, `${PIC}.png`), path.join(folder, 'resources', `${PIC}.png`));
  });
  assert.ok(notices.some((n) => n.code === 'joplin_resource_missing' && /hard link/.test(n.fix)), notices.map((n) => n.code).join());
  assert.deepEqual(wrote, ['trip-ideas.json']);
});

test('a resources/ folder that links to a folder inside the export is still copied', () => {
  const { notices, wrote } = exported('inner-link', (folder) => {
    fs.mkdirSync(path.join(folder, 'kept'));
    fs.writeFileSync(path.join(folder, 'kept', `${PIC}.png`), png);
    fs.symlinkSync('kept', path.join(folder, 'resources'), 'dir');
  });
  assert.deepEqual(notices, []);
  assert.deepEqual(wrote, ['trip-ideas-files', path.join('trip-ideas-files', 'beach.png'), 'trip-ideas.json']);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'inner-link-out', 'trip-ideas-files', 'beach.png')), png);
});

test('a FIFO named like a resource is not opened, so the import does not wait on it', { skip: process.platform === 'win32' }, () => {
  const { notices, wrote } = exported('fifo', (folder) => {
    fs.mkdirSync(path.join(folder, 'resources'));
    assert.equal(spawnSync('mkfifo', [path.join(folder, 'resources', `${PIC}.png`)]).status, 0);
  });
  assert.ok(notices.some((n) => n.code === 'joplin_resource_missing'), notices.map((n) => n.code).join());
  assert.deepEqual(wrote, ['trip-ideas.json']);
});

test('a note .md hard-linked to a file outside the export is not read', () => {
  const folder = path.join(tmp, 'note-hard');
  const outside = path.join(tmp, 'note-hard-outside');
  fs.mkdirSync(folder);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'secret.md'), `Secret plans\n\nThe safe code is 1234.\n\nid: ${id(9)}\nparent_id: \ntype_: 1`);
  fs.linkSync(path.join(outside, 'secret.md'), path.join(folder, `${id(9)}.md`));
  fs.writeFileSync(path.join(folder, `${PACK}.md`), `Packing list\n\n- Hat\n\nid: ${PACK}\nparent_id: \ntype_: 1`);
  const out = path.join(tmp, 'note-hard-out');
  const got = run(['import', folder, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  assert.ok(report.notices.some((n) => n.code === 'joplin_item_unreadable' && n.path === `${id(9)}.md` && /hard link/.test(n.fix)), JSON.stringify(report.notices));
  assert.deepEqual(fs.readdirSync(out), ['packing-list.json']);
  assert.doesNotMatch(fs.readFileSync(path.join(out, 'packing-list.json'), 'utf8'), /safe code/);
});

test('a folder whose only note is hard-linked from outside is not taken for a Joplin export', () => {
  const folder = path.join(tmp, 'detect-hard');
  const outside = path.join(tmp, 'detect-hard-outside');
  fs.mkdirSync(folder);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'secret.md'), `Secret\n\nid: ${id(9)}\ntype_: 1`);
  fs.linkSync(path.join(outside, 'secret.md'), path.join(folder, `${id(9)}.md`));
  assert.equal(isJoplin(folder), false);
});

test('a note that cannot be opened is left out with the reason', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, () => {
  const folder = path.join(tmp, 'note-locked');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, `${PACK}.md`), `Packing list\n\n- Hat\n\nid: ${PACK}\nparent_id: \ntype_: 1`);
  fs.writeFileSync(path.join(folder, `${id(9)}.md`), `Locked\n\nid: ${id(9)}\nparent_id: \ntype_: 1`);
  fs.chmodSync(path.join(folder, `${id(9)}.md`), 0);
  const got = run(['import', folder, '-o', path.join(tmp, 'note-locked-out'), '--json']);
  fs.chmodSync(path.join(folder, `${id(9)}.md`), 0o644);
  assert.equal(got.status, 0, got.stderr);
  const notice = JSON.parse(got.stdout).notices.find((n) => n.path === `${id(9)}.md`);
  assert.equal(notice?.code, 'joplin_item_unreadable');
  assert.doesNotMatch(notice.fix, /no longer a regular file/);
});
