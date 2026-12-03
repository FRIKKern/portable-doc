import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importBookStack } from './bookstack-import.js';
import { ENTRY_CAP_MB, zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-bookstack-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const flat = (v) => JSON.stringify(v);
const readDoc = (...parts) => JSON.parse(fs.readFileSync(path.join(...parts), 'utf8'));
const links = (doc) => [...flat(doc.blocks).matchAll(/"href":"([^"]*)"/g)].map((m) => m[1]);
const dataOf = (book) => JSON.stringify({ instance: { id: 'x', version: 'v25.02' }, exported_at: '2025-03-01T10:00:00.000000Z', book });
// An export from its book and [[name, data]...] more files: data.json first, as BookStack writes it.
function exported(name, book, more = []) {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, zip([{ name: 'data.json', data: dataOf(book) }, ...more.map(([n, d]) => ({ name: n, data: d }))]));
  return file;
}

// Two chapters, four pages (one HTML, three Markdown), listed out of order: priority decides.
const BOOK = {
  id: 1,
  name: 'Field Guide',
  chapters: [
    {
      id: 20, name: 'Using it', priority: 3, pages: [
        { id: 201, name: 'Usage', priority: 2, markdown: '# Usage\n\nGo [back](/books/field-guide/page/welcome#hi).\n', created_at: '2024-03-01T12:00:00.000000Z' },
        { id: 200, name: 'Setup', priority: 1, markdown: '# Setup\n\nSet it up.\n' },
      ],
    },
    {
      id: 10, name: 'Getting started', priority: 1, pages: [
        {
          id: 101, name: 'Install', priority: 2,
          markdown: '# Install\n\nThen read [the setup](https://wiki.example.com/books/field-guide/page/setup).\n\n![Screen]([[bsexport:image:7]])\n',
          html: '<p>not read: the page has Markdown</p>',
          tags: [{ name: 'level', value: 'easy' }, { name: 'cli' }],
          created_at: '2024-01-15T09:30:00.000000Z', updated_at: '2024-02-01T18:00:00.000000Z',
          images: [{ id: 7, name: 'shot.png', file: 'shot.png', type: 'gallery' }],
        },
        {
          id: 100, name: 'Welcome', priority: 1,
          html: '<h1 id="hi">Hi</h1><p>See <a href="[[bsexport:page:201]]">Usage</a>.</p><p><img src="https://cdn.example.com/logo.png" alt="Logo"></p>',
        },
      ],
    },
  ],
};

test('a BookStack export imports into chapter folders in order: index, tags, dates, links rewritten, image copied, nothing fetched', (t) => {
  const file = exported('guide.zip', BOOK, [['files/shot.png', png]]);
  const out = path.join(tmp, 'guide');
  const fetched = [];
  t.mock.method(globalThis, 'fetch', async (...args) => {
    fetched.push(args);
    throw new Error('no fetch');
  });
  const got = importBookStack(file, out);
  assert.equal(got.error, undefined, flat(got.error));
  assert.deepEqual(fetched, []);
  assert.deepEqual(fs.readdirSync(out).sort(), ['getting-started', 'index.json', 'using-it']);
  assert.deepEqual(fs.readdirSync(path.join(out, 'getting-started')).sort(), ['install-images', 'install.json', 'welcome.json']);
  const order = ['getting-started/welcome.json', 'getting-started/install.json', 'using-it/setup.json', 'using-it/usage.json'];
  assert.deepEqual(order.map((f) => readDoc(out, f).meta.order), [1, 2, 3, 4]);

  const welcome = readDoc(out, 'getting-started', 'welcome.json');
  assert.equal(welcome.title, 'Welcome');
  assert.equal(welcome.blocks[0].type, 'heading', flat(welcome.blocks));
  assert.ok(links(welcome).includes('../using-it/usage.json'), flat(welcome.blocks));
  assert.ok(flat(welcome.blocks).includes('"src":"https://cdn.example.com/logo.png"'), flat(welcome.blocks));

  const install = readDoc(out, 'getting-started', 'install.json');
  assert.deepEqual(install.meta.tags, ['level: easy', 'cli']);
  assert.equal(install.meta.date, '2024-01-15T09:30:00Z');
  assert.equal(install.meta.updated, '2024-02-01T18:00:00Z');
  assert.ok(!flat(install.blocks).includes('not read'), flat(install.blocks));
  assert.ok(links(install).includes('../using-it/setup.json'), flat(install.blocks));
  assert.equal(install.blocks.find((b) => b.type === 'image')?.src, './install-images/shot.png', flat(install.blocks));
  assert.deepEqual(fs.readFileSync(path.join(out, 'getting-started', 'install-images', 'shot.png')), png);

  const usage = readDoc(out, 'using-it', 'usage.json');
  assert.equal(usage.meta.date, '2024-03-01T12:00:00Z');
  assert.ok(links(usage).includes('../getting-started/welcome.json#hi'), flat(usage.blocks));

  const index = readDoc(out, 'index.json');
  assert.equal(index.title, 'Field Guide');
  assert.deepEqual(index.blocks.filter((b) => b.type === 'heading').map((b) => b.content[0].value), ['Field Guide', 'Getting started', 'Using it']);
  assert.deepEqual(links(index), order.map((f) => `./${f}`));
  for (const f of ['index.json', ...order]) assert.equal(run(['validate', path.join(out, f)]).status, 0, f);
});

test('import picks a BookStack export by its data.json and needs -o', () => {
  const file = exported('cli.zip', BOOK, [['files/shot.png', png]]);
  const out = path.join(tmp, 'cli');
  const r = run(['import', file, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).files.length, 5);
  assert.equal(run(['import', file]).status, 2);
});

test('a zip bomb is refused by the zip limits under 1 s, exit 2, and no doc is written', () => {
  const file = exported('bomb.zip', BOOK, [['files/shot.png', Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024)]]);
  const got = underBudget(1000, () => importBookStack(file, path.join(tmp, 'bomb-direct')));
  assert.match(got.error?.message ?? '', new RegExp(`inflates past ${ENTRY_CAP_MB} MB`));
  const out = path.join(tmp, 'bomb');
  const r = run(['import', file, '-o', out]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, new RegExp(`inflates past ${ENTRY_CAP_MB} MB`));
  assert.ok(!fs.existsSync(out));
});

test('a chapter of 100,000 pages is cut by the work meter, under 1 s', () => {
  const book = { name: 'Many', chapters: [{ id: 1, name: 'All', pages: Array.from({ length: 100_000 }, (_, i) => ({ id: i, name: 'p', markdown: 'x' })) }] };
  const file = exported('many.zip', book);
  // Room for data.json, its zip entry, the chapter and about 50 pages: the rest are left out, not read.
  const got = underBudget(1000, () => importBookStack(file, path.join(tmp, 'many'), { limits: { budget: dataOf(book).length + 64 * 52 } }));
  assert.ok(got.notices.some((n) => n.code === 'import_work_spent'), flat(got.notices));
  assert.ok(got.docs.length > 10 && got.docs.length < 100, String(got.docs.length));
});

test('a zip with no book in data.json is refused, exit 2', () => {
  const file = path.join(tmp, 'other.zip');
  fs.writeFileSync(file, zip([{ name: 'data.json', data: '{"rows":[]}' }]));
  const r = run(['import', file, '-o', path.join(tmp, 'other')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no book in data\.json/);
});
