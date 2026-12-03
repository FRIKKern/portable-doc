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
const pdf = Buffer.from('%PDF-1.4\n');
const flat = (v) => JSON.stringify(v);
const read = (...p) => JSON.parse(fs.readFileSync(path.join(...p), 'utf8'));
const exported = (name, entries) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, zip(entries));
  return file;
};

const METADATA = {
  exportVersion: 1,
  documents: [
    { path: 'Handbook/Welcome.md', urlId: 'aB3dE5gH7j', title: 'Welcome!', createdAt: '2024-01-15T09:30:00.000Z', updatedAt: '2024-02-01T18:00:00.000Z' },
    { path: 'Handbook/Welcome/Setup.md', urlId: 'Zx9Yw8Vu7T', title: 'Setup' },
    { path: 'Notes/Old.md', urlId: 'q1w2e3r4t5', title: 'Old', archivedAt: '2024-03-01T00:00:00.000Z' },
  ],
  attachments: [{ id: 'att-1', key: 'Handbook/uploads/spec.pdf', name: 'spec.pdf' }],
};
const WIKI = [
  { name: 'metadata.json', data: JSON.stringify(METADATA) },
  { name: 'Handbook/Welcome.md', data: '# Welcome!\n\nSee [setup](/doc/setup-Zx9Yw8Vu7T#step-1) and [ideas](../Notes/Ideas.md).\n\n![diagram](uploads/abc/diagram.png)\n' },
  { name: 'Handbook/Welcome/Setup.md', data: '# Setup\n\nBack to [welcome](https://wiki.example.com/doc/welcome-aB3dE5gH7j). Read [the spec](/api/attachments.redirect?id=att-1).\n' },
  { name: 'Handbook/uploads/abc/diagram.png', data: png },
  { name: 'Handbook/uploads/spec.pdf', data: pdf },
  { name: 'Notes/Ideas.md', data: 'Ideas here, and [a site](https://example.com/x.png).\n' },
  { name: 'Notes/Old.md', data: 'Old.\n' },
];

test('an Outline export imports as collection folders, the child under its parent, links rewritten, attachments copied, the archived one skipped', () => {
  const out = path.join(tmp, 'wiki');
  const r = run(['import', exported('wiki.zip', WIKI), '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['handbook', 'notes']);
  assert.deepEqual(fs.readdirSync(path.join(out, 'handbook')), ['welcome']);
  assert.deepEqual(fs.readdirSync(path.join(out, 'handbook', 'welcome')).sort(), ['index-files', 'index.json', 'setup-files', 'setup.json']);
  assert.deepEqual(fs.readdirSync(path.join(out, 'notes')), ['ideas.json']);
  const welcome = read(out, 'handbook', 'welcome', 'index.json');
  assert.equal(welcome.title, 'Welcome!');
  assert.deepEqual(welcome.meta, { date: '2024-01-15T09:30:00Z', updated: '2024-02-01T18:00:00Z' });
  assert.notEqual(welcome.blocks[0].type, 'heading');
  assert.ok(flat(welcome.blocks).includes('"href":"./setup.json#step-1"'), flat(welcome.blocks));
  assert.ok(flat(welcome.blocks).includes('"href":"../../notes/ideas.json"'), flat(welcome.blocks));
  assert.ok(flat(welcome.blocks).includes('"src":"./index-files/diagram.png"'), flat(welcome.blocks));
  assert.deepEqual(fs.readFileSync(path.join(out, 'handbook', 'welcome', 'index-files', 'diagram.png')), png);
  const setup = read(out, 'handbook', 'welcome', 'setup.json');
  assert.ok(flat(setup.blocks).includes('"href":"./index.json"'), flat(setup.blocks));
  assert.ok(flat(setup.blocks).includes('"href":"./setup-files/spec.pdf"'), flat(setup.blocks));
  assert.deepEqual(fs.readFileSync(path.join(out, 'handbook', 'welcome', 'setup-files', 'spec.pdf')), pdf);
  const ideas = read(out, 'notes', 'ideas.json');
  assert.equal(ideas.title, 'Ideas');
  assert.ok(flat(ideas.blocks).includes('"href":"https://example.com/x.png"'));
  assert.deepEqual(JSON.parse(r.stdout).notices, [{ code: 'outline_archived_skipped', path: '', count: 1, fix: 'archived and deleted documents are skipped; give --archived to import them' }]);
  for (const f of ['handbook/welcome/index.json', 'handbook/welcome/setup.json', 'notes/ideas.json']) assert.equal(run(['validate', path.join(out, f)]).status, 0, f);
});

test('--archived imports the archived document too, and goes only with an Outline export; a BookStack zip is not one', () => {
  const out = path.join(tmp, 'all');
  assert.equal(run(['import', exported('all.zip', WIKI), '-o', out, '--archived']).status, 0);
  assert.equal(read(out, 'notes', 'old.json').title, 'Old');
  const md = path.join(tmp, 'note.md');
  fs.writeFileSync(md, 'Hi.\n');
  assert.match(run(['import', md, '--archived']).stderr, /--archived goes with an Outline wiki export/);
  assert.equal(isOutline(exported('bookstack.zip', [{ name: 'data.json', data: '{}' }, { name: 'files/a.md', data: 'x' }])), false);
  assert.equal(isOutline(exported('flat.zip', [{ name: 'a.md', data: 'x' }, { name: 'b/c.mdx', data: 'x' }])), false);
});

test('nothing is fetched: a stubbed fetch is never called', () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => void calls++;
  try {
    assert.equal(readOutline(zip(WIKI)).docs.length, 3);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(calls, 0);
});

test('a zip bomb is refused by the zip limits, exit 2, and no doc is written', () => {
  const file = exported('bomb.zip', [...WIKI, { name: 'Handbook/uploads/big.bin', data: Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024) }]);
  const out = path.join(tmp, 'bomb');
  const r = run(['import', file, '-o', out]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, new RegExp(`inflates past ${ENTRY_CAP_MB} MB`));
  assert.ok(!fs.existsSync(out));
});

test('a hostile export, 40,000 documents, one 500 folders down and 1,000 unknown links, is cut by the work meter under 1 s', () => {
  const entries = [
    { name: 'Big/Links.md', data: '[a](/doc/x-nope) '.repeat(1000) },
    { name: `Big/${'a/'.repeat(500)}deep.md`, data: 'Deep.\n', store: true },
    ...Array.from({ length: 40_000 }, (_, i) => ({ name: `Big/p${i}.md`, data: '', store: true })),
  ];
  const bytes = zip(entries);
  const got = underBudget(1000, () => readOutline(bytes));
  const cut = got.notices.find((n) => n.code === 'import_work_spent');
  assert.ok(cut?.count > 0, flat(got.notices));
  assert.ok(got.docs.length > 1 && got.docs.length < 40_000, String(got.docs.length));
  assert.ok(!got.docs.some((d) => d.file.endsWith('deep.json')));
  assert.ok(flat(got.docs[0].doc.blocks).includes('"href":"/doc/x-nope"'));
});
