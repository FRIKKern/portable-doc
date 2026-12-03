import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { isOutline, readOutline } from './outline-wiki-import.js';
import { ENTRY_CAP_MB, zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-outline-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const flat = (v) => JSON.stringify(v);
const read = (...p) => JSON.parse(fs.readFileSync(path.join(...p), 'utf8'));
const exported = (name, files) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, zip(Object.entries(files).map(([n, data]) => ({ name: n, data }))));
  return file;
};

const WIKI = {
  'metadata.json': JSON.stringify({ exportVersion: 1, version: '0.80.0' }),
  'Engineering/Onboarding.md': '# Onboarding\n\nSee [Deploys](/doc/deploys-AbCdEf1234) and [the laptop](Onboarding/Laptop%20setup.md).\n\n![Diagram](uploads/diagram.png)\n',
  'Engineering/Onboarding/Laptop setup.md': 'Back to [Onboarding](../Onboarding.md#first-day).\n',
  'Engineering/Old notes.md': 'Gone.\n',
  'Engineering/uploads/diagram.png': png,
  'Operations/Deploys.md': 'Ship it.\n',
  'Engineering.json': JSON.stringify({ collection: { name: 'Engineering' }, documents: { a: { id: 'a', urlId: 'Zz9Yy8Xx7W', title: 'Old notes', archivedAt: '2025-03-01T00:00:00.000Z' } } }),
  'Operations.json': JSON.stringify({ collection: { name: 'Operations' }, documents: { b: { id: 'b', urlId: 'AbCdEf1234', title: 'Deploys', createdAt: '2025-01-02T03:04:05.000Z', updatedAt: '2025-02-03T04:05:06.000Z' } } }),
};

test('an Outline export imports as collection folders, the child under its parent, links rewritten and the attachment copied', () => {
  const file = exported('wiki.zip', WIKI);
  assert.ok(isOutline(file));
  const out = path.join(tmp, 'wiki');
  const r = run(['import', file, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['engineering', 'operations']);
  assert.deepEqual(fs.readdirSync(path.join(out, 'engineering')).sort(), ['onboarding']);
  assert.deepEqual(fs.readdirSync(path.join(out, 'engineering', 'onboarding')).sort(), ['index-files', 'index.json', 'laptop-setup.json']);
  const parent = read(out, 'engineering', 'onboarding', 'index.json');
  assert.equal(parent.title, 'Onboarding');
  assert.ok(flat(parent.blocks).includes('"href":"../../operations/deploys.json"'), flat(parent.blocks));
  assert.ok(flat(parent.blocks).includes('"href":"./laptop-setup.json"'), flat(parent.blocks));
  assert.ok(flat(parent.blocks).includes('"src":"./index-files/diagram.png"'), flat(parent.blocks));
  assert.deepEqual(fs.readFileSync(path.join(out, 'engineering', 'onboarding', 'index-files', 'diagram.png')), png);
  const child = read(out, 'engineering', 'onboarding', 'laptop-setup.json');
  assert.equal(child.title, 'Laptop setup');
  assert.ok(flat(child.blocks).includes('"href":"./index.json#first-day"'), flat(child.blocks));
  assert.deepEqual(read(out, 'operations', 'deploys.json').meta, { date: '2025-01-02T03:04:05Z', updated: '2025-02-03T04:05:06Z' });
  assert.deepEqual(JSON.parse(r.stdout).notices.map((n) => [n.code, n.count]), [['outline_archived_left_out', 1]]);
  for (const f of ['engineering/onboarding/index.json', 'engineering/onboarding/laptop-setup.json', 'operations/deploys.json']) assert.equal(run(['validate', path.join(out, f)]).status, 0, f);
});

test('an archived document is skipped unless --archived, and nothing is fetched', () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => void calls++;
  try {
    const bytes = fs.readFileSync(exported('archived.zip', WIKI));
    assert.ok(!readOutline(bytes).docs.some((d) => d.file === 'engineering/old-notes.json'));
    const kept = readOutline(bytes, { archived: true });
    assert.deepEqual(kept.docs.find((d) => d.file === 'engineering/old-notes.json')?.doc.meta, { archived: true });
    assert.deepEqual(kept.notices, []);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(calls, 0);
  fs.writeFileSync(path.join(tmp, 'note.md'), 'Hi.\n');
  const r = run(['import', path.join(tmp, 'note.md'), '--archived']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--archived goes with an Outline wiki export/);
});

test('a zip bomb is refused by the zip limits, exit 2, and no doc is written', () => {
  const file = exported('bomb.zip', { ...WIKI, 'Engineering/uploads/big.png': Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024) });
  const out = path.join(tmp, 'bomb');
  const r = run(['import', file, '-o', out]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, new RegExp(`inflates past ${ENTRY_CAP_MB} MB`));
  assert.ok(!fs.existsSync(out));
});

test('a hostile export, 6,000 documents and 5,000 unknown links, is cut by the work meter under 1 s', () => {
  const files = { 'Big/Links.md': '[x](/doc/nothing-AAAAAAAAAA) '.repeat(5_000) };
  for (let i = 0; i < 6_000; i++) files[`Big/p${i}.md`] = '';
  const bytes = fs.readFileSync(exported('hostile.zip', files));
  const got = underBudget(1000, () => readOutline(bytes));
  const cut = got.notices.find((n) => n.code === 'import_work_spent');
  assert.ok(cut?.count > 0, flat(got.notices));
  assert.ok(got.docs.length > 0 && got.docs.length < 6_001, String(got.docs.length));
});
