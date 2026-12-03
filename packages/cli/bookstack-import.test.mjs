import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readBookStack } from './bookstack-import.js';
import { ENTRY_CAP_MB, zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-bookstack-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const flat = (v) => JSON.stringify(v);
const read = (...p) => JSON.parse(fs.readFileSync(path.join(...p), 'utf8'));
// A BookStack export: data.json holding `book`, and each [name, data] of `files` under files/.
function exported(name, book, files = []) {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, zip([{ name: 'data.json', data: JSON.stringify({ instance: { version: 'v24.12' }, exported_at: '2024-12-01T10:00:00Z', book }) }, ...files.map(([n, data]) => ({ name: `files/${n}`, data }))]));
  return file;
}

const BOOK = {
  id: 1,
  name: 'Handbook',
  chapters: [
    { id: 11, name: 'Using it', priority: 2, pages: [
      { id: 3, name: 'Search', priority: 1, markdown: '# Search\n\nType a word.\n', tags: [{ name: 'how-to' }] },
      { id: 4, name: 'Share', priority: 2, markdown: 'Send the link.\n\n![logo](https://cdn.example.com/logo.png)\n' },
    ] },
    { id: 10, name: 'Getting started', priority: 1, pages: [
      { id: 1, name: 'Welcome', priority: 2, created_at: '2024-01-15T09:30:00.000000Z', updated_at: '2024-02-01T18:00:00.000000Z', markdown: '',
        tags: [{ name: 'intro' }, { name: 'audience', value: 'staff' }],
        html: '<p>Read <a href="https://wiki.example.com/books/handbook/page/install-the-app">Install the app</a> and <a href="[[bsexport:page:3]]">Search</a>.</p><p><img src="[[bsexport:image:7]]" alt="Diagram"></p>',
        images: [{ id: 7, name: 'diagram.png', file: 'a1b2c3.png', type: 'gallery' }] },
      { id: 2, name: 'Install the app', priority: 1, markdown: 'Download it.\n' },
    ] },
  ],
};

test('a BookStack book imports as chapter folders of docs in order, an index, tags, dates, links rewritten and the image copied', () => {
  const out = path.join(tmp, 'book');
  const r = run(['import', exported('book.zip', BOOK, [['a1b2c3.png', png]]), '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['getting-started', 'index.json', 'using-it']);
  assert.deepEqual(fs.readdirSync(path.join(out, 'getting-started')).sort(), ['install-the-app.json', 'welcome-images', 'welcome.json']);
  const welcome = read(out, 'getting-started', 'welcome.json');
  assert.equal(welcome.title, 'Welcome');
  assert.deepEqual(welcome.meta, { order: 2, tags: ['intro', 'audience: staff'], date: '2024-01-15T09:30:00Z', updated: '2024-02-01T18:00:00Z' });
  assert.ok(flat(welcome.blocks).includes('"href":"./install-the-app.json"'), flat(welcome.blocks));
  assert.ok(flat(welcome.blocks).includes('"href":"../using-it/search.json"'), flat(welcome.blocks));
  assert.ok(flat(welcome.blocks).includes('"src":"./welcome-images/diagram.png"'), flat(welcome.blocks));
  assert.deepEqual(fs.readFileSync(path.join(out, 'getting-started', 'welcome-images', 'diagram.png')), png);
  assert.equal(read(out, 'getting-started', 'install-the-app.json').meta.order, 1);
  assert.deepEqual(read(out, 'using-it', 'search.json').meta, { order: 3, tags: ['how-to'] });
  assert.equal(read(out, 'using-it', 'share.json').meta.order, 4);
  const index = read(out, 'index.json');
  assert.equal(index.title, 'Handbook');
  const hrefs = [...flat(index.blocks).matchAll(/"href":"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(hrefs, ['./getting-started/install-the-app.json', './getting-started/welcome.json', './using-it/search.json', './using-it/share.json']);
  assert.equal(JSON.parse(r.stdout).files.length, 5);
  for (const f of ['index.json', 'getting-started/welcome.json', 'using-it/share.json']) assert.equal(run(['validate', path.join(out, f)]).status, 0, f);
});

test('nothing is fetched: a stubbed fetch is never called, and an address-only image stays as written', () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => void calls++;
  try {
    const got = readBookStack(fs.readFileSync(exported('nofetch.zip', BOOK, [['a1b2c3.png', png]])));
    assert.deepEqual(got.docs.map((d) => [d.file, d.images.length]), [['getting-started/install-the-app.json', 0], ['getting-started/welcome.json', 1], ['using-it/search.json', 0], ['using-it/share.json', 0]]);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(calls, 0);
});

test('a zip bomb is refused by the zip limits, exit 2, and no doc is written', () => {
  const file = exported('bomb.zip', BOOK, [['a1b2c3.png', Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024)]]);
  const out = path.join(tmp, 'bomb');
  const r = run(['import', file, '-o', out]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, new RegExp(`inflates past ${ENTRY_CAP_MB} MB`));
  assert.ok(!fs.existsSync(out));
});

test('a hostile book, 50,000 pages and 50,000 unknown references, is cut by the work meter under 1 s', () => {
  const pages = Array.from({ length: 50_000 }, (_, i) => ({ id: i + 2, name: `p${i}`, priority: i + 1 }));
  pages.unshift({ id: 1, name: 'Refs', priority: 0, html: `<p>${'[[bsexport:image:999]]'.repeat(50_000)}</p>` });
  const bytes = fs.readFileSync(exported('hostile.zip', { name: 'Big', pages }));
  const got = underBudget(1000, () => readBookStack(bytes));
  const cut = got.notices.find((n) => n.code === 'import_work_spent');
  assert.ok(cut?.count > 0, flat(got.notices));
  assert.ok(got.docs.length > 0 && got.docs.length < 50_001, String(got.docs.length));
  assert.equal(got.docs[0].notices.find((n) => n.code === 'bookstack_ref_kept')?.count, 50_000);
});

test('-o is required, and a zip with no data.json is not a BookStack export', () => {
  assert.equal(run(['import', exported('noout.zip', BOOK)]).status, 2);
  const file = path.join(tmp, 'other.zip');
  fs.writeFileSync(file, zip([{ name: 'readme.txt', data: 'hi' }]));
  assert.match(readBookStack(fs.readFileSync(file)).error.message, /no data\.json/);
});
