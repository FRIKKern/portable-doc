import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importBear } from './bear-import.js';
import { ENTRY_CAP_MB, zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-bear-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const info = (bear) => JSON.stringify({ version: 2, type: 'net.daringfireball.markdown', creatorIdentifier: 'net.shinyfrog.bear', 'net.shinyfrog.bear': bear });
// A backup from [bundle, [[file, data]...]]: each file under Backup.bear2bk/<bundle>.textbundle/.
function backup(name, bundles) {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, zip(bundles.flatMap(([b, files]) => files.map(([n, data]) => ({ name: `Backup.bear2bk/${b}.textbundle/${n}`, data })))));
  return file;
}
const flat = (v) => JSON.stringify(v);

const THREE = [
  ['Beach trip', [
    ['text.markdown', '# Beach trip\n\nPacked light. #travel #summer\n\n![The beach](assets/a.png)\n'],
    ['info.json', info({ creationDate: '2024-01-15T09:30:00Z', modificationDate: '2024-02-01T18:00:00Z', pinned: 0, archived: 0, trashed: 0 })],
    ['assets/a.png', png],
  ]],
  ['Packing list', [
    ['text.markdown', '# Packing list\n\nFor the [[Beach trip]], and [[Nowhere]].\n'],
    ['info.json', info({ creationDate: '2024-01-10T08:00:00Z', modificationDate: '2024-01-11T08:00:00Z', pinned: 1, archived: 0, trashed: 0 })],
  ]],
  ['Old idea', [
    ['text.markdown', '# Old idea\n\nGone.\n'],
    ['info.json', info({ creationDate: '2023-01-01T00:00:00Z', modificationDate: '2023-01-02T00:00:00Z', trashed: 1 })],
  ]],
];

test('a .bear2bk imports one doc per live note: tags, dates, pinned, the image beside its doc, the [[link]] rewritten, the trashed note counted', () => {
  const out = path.join(tmp, 'three');
  const r = run(['import', backup('three.bear2bk', THREE), '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.deepEqual(fs.readdirSync(out).sort(), ['beach-trip-assets', 'beach-trip.json', 'packing-list.json']);
  const beach = JSON.parse(fs.readFileSync(path.join(out, 'beach-trip.json'), 'utf8'));
  assert.deepEqual(beach.meta.tags, ['travel', 'summer']);
  assert.equal(beach.meta.date, '2024-01-15T09:30:00Z');
  assert.equal(beach.meta.updated, '2024-02-01T18:00:00Z');
  assert.equal(beach.meta.pinned, undefined);
  assert.equal(beach.blocks.find((b) => b.type === 'image')?.src, './beach-trip-assets/a.png', flat(beach.blocks));
  assert.deepEqual(fs.readFileSync(path.join(out, 'beach-trip-assets', 'a.png')), png);
  const packing = JSON.parse(fs.readFileSync(path.join(out, 'packing-list.json'), 'utf8'));
  assert.equal(packing.meta.pinned, true);
  assert.equal(packing.meta.date, '2024-01-10T08:00:00Z');
  assert.ok(flat(packing.blocks).includes('{"type":"link","href":"./beach-trip.json"'), flat(packing.blocks));
  // A [[link]] to a note not in the backup stays a wikilink.
  assert.ok(flat(packing.blocks).includes('"type":"wikilink","target":"Nowhere"'), flat(packing.blocks));
  const trashed = report.notices.find((n) => n.code === 'bear_trashed_left_out');
  assert.equal(trashed?.count, 1, flat(report.notices));
  assert.equal(report.files.length, 2);
  // Each doc passes validate.
  for (const f of ['beach-trip.json', 'packing-list.json']) assert.equal(run(['validate', path.join(out, f)]).status, 0, f);
});

test('two notes of one title get clash-safe names', () => {
  const out = path.join(tmp, 'clash');
  const note = (t) => [['text.markdown', `# ${t}\n`], ['info.json', info({})]];
  const got = importBear(backup('clash.bear2bk', [['Ideas', note('Ideas')], ['ideas', note('ideas')]]), out);
  assert.deepEqual(got.docs.map((d) => path.basename(d.output)), ['ideas.json', 'ideas-2.json']);
});

test('a zip bomb is refused by the zip limits, exit 2, and no doc is written', () => {
  const file = backup('bomb.bear2bk', [['Bomb', [['text.markdown', '# Bomb\n'], ['assets/big.png', Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024)]]]]);
  const out = path.join(tmp, 'bomb');
  const r = run(['import', file, '-o', out]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, new RegExp(`inflates past ${ENTRY_CAP_MB} MB`));
  assert.ok(!fs.existsSync(out));
});

test('10,000 empty bundles are cut by the work meter, under 1 s', () => {
  const many = Array.from({ length: 10_000 }, (_, i) => [`n${i}`, [['text.markdown', '']]]);
  const file = backup('many.bear2bk', many);
  const got = underBudget(1000, () => importBear(file, path.join(tmp, 'many'), { limits: { budget: 20_000 } }));
  const cut = got.notices.find((n) => n.code === 'import_work_spent');
  assert.ok(cut?.count > 0, flat(got.notices));
  assert.ok(got.docs.length < 10_000 && got.docs.length > 0, String(got.docs.length));
});

test('-o is required, and a zip with no bundle is refused, exit 2', () => {
  assert.equal(run(['import', backup('noout.bear2bk', THREE)]).status, 2);
  const file = path.join(tmp, 'empty.bear2bk');
  fs.writeFileSync(file, zip([{ name: 'readme.txt', data: 'hi' }]));
  const r = run(['import', file, '-o', path.join(tmp, 'empty')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no \.textbundle/);
});
