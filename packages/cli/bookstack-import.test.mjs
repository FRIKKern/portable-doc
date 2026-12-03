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
const read = (...parts) => JSON.parse(fs.readFileSync(path.join(...parts), 'utf8'));
// A BookStack portable zip: data.json and each [name, data] under files/.
function exported(name, data, files = []) {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, zip([{ name: 'data.json', data: JSON.stringify(data) }, ...files.map(([n, d]) => ({ name: `files/${n}`, data: d }))]));
  return file;
}

// Two chapters listed out of order (priority says Basics first), Welcome HTML, the rest Markdown.
const BOOK = {
  instance: { id: 'synthetic', version: 'v25.02' },
  book: {
    id: 9, name: 'The Book', tags: [],
    chapters: [
      { id: 20, name: 'Advanced', priority: 3, pages: [
        { id: 3, name: 'Tuning', priority: 1, markdown: 'Back to [the welcome](https://wiki.example.org/books/the-book/page/welcome).\n\n![Far](https://img.example.org/far.png)\n', tags: [{ name: 'perf' }], images: [] },
        { id: 4, name: 'Limits', priority: 2, markdown: 'The limits.\n', tags: [{ name: 'status', value: 'draft' }], created_at: '2024-03-01T10:00:00.000000Z', updated_at: '2024-03-02T11:00:00.000000Z', images: [] },
      ] },
      { id: 10, name: 'Basics', priority: 1, pages: [
        { id: 1, name: 'Welcome', priority: 2, html: '<p>Read <a href="[[bsexport:page:3]]">tuning</a>.</p><p><img src="[[bsexport:image:7]]" alt="Logo"></p>', tags: [], images: [{ id: 7, name: 'logo.png', file: 'abc123.png', type: 'gallery' }] },
        { id: 2, name: 'Setup', priority: 1, markdown: '# Setup\n\nInstall it.\n', tags: [{ name: 'guide' }], created_at: '2024-01-15T09:30:00.000000Z', images: [] },
      ] },
    ],
    pages: [],
  },
};

test('a BookStack book imports into chapter folders in order, with indexes, tags, dates, the link rewritten and the image copied; nothing is fetched', async () => {
  const out = path.join(tmp, 'book');
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = async () => {
    fetched++;
    throw new Error('no fetch');
  };
  let got;
  try {
    got = importBookStack(exported('book.zip', BOOK, [['abc123.png', png]]), out);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(fetched, 0);
  assert.equal(got.error, undefined, flat(got.error));
  assert.deepEqual(fs.readdirSync(out).sort(), ['1-basics', '2-advanced', 'index.json']);
  assert.deepEqual(fs.readdirSync(path.join(out, '1-basics')).sort(), ['1-setup.json', '2-welcome.json', 'abc123.png', 'index.json']);
  assert.deepEqual(fs.readdirSync(path.join(out, '2-advanced')).sort(), ['1-tuning.json', '2-limits.json', 'index.json']);
  assert.ok(flat(read(out, 'index.json')).includes('"href":"./1-basics/index.json"'), flat(read(out, 'index.json')));
  const chapter = flat(read(out, '1-basics', 'index.json'));
  assert.ok(chapter.indexOf('./1-setup.json') < chapter.indexOf('./2-welcome.json'), chapter);
  const setup = read(out, '1-basics', '1-setup.json');
  assert.equal(setup.title, 'Setup');
  assert.deepEqual(setup.meta.tags, ['guide']);
  assert.equal(setup.meta.order, 1);
  assert.equal(setup.meta.date, '2024-01-15T09:30:00Z');
  const welcome = read(out, '1-basics', '2-welcome.json');
  assert.equal(welcome.meta.order, 2);
  assert.ok(flat(welcome.blocks).includes('"href":"../2-advanced/1-tuning.json"'), flat(welcome.blocks));
  assert.ok(flat(welcome.blocks).includes('"src":"./abc123.png"'), flat(welcome.blocks));
  assert.deepEqual(fs.readFileSync(path.join(out, '1-basics', 'abc123.png')), png);
  const tuning = flat(read(out, '2-advanced', '1-tuning.json'));
  assert.ok(tuning.includes('"href":"../1-basics/2-welcome.json"'), tuning);
  assert.ok(tuning.includes('https://img.example.org/far.png'), tuning);
  const limits = read(out, '2-advanced', '2-limits.json');
  assert.deepEqual(limits.meta.tags, ['status: draft']);
  assert.equal(limits.meta.updated, '2024-03-02T11:00:00Z');
  assert.equal(got.docs.length, 4);
});

test('import picks a .zip up as a BookStack export, and each doc it writes passes validate', () => {
  const out = path.join(tmp, 'cli');
  const r = run(['import', exported('cli.zip', BOOK, [['abc123.png', png]]), '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).files.length, 4);
  for (const f of ['index.json', '1-basics/index.json', '1-basics/1-setup.json', '1-basics/2-welcome.json', '2-advanced/1-tuning.json', '2-advanced/2-limits.json']) assert.equal(run(['validate', path.join(out, f)]).status, 0, f);
});

test('a zip bomb is refused by the zip limits, exit 2, and nothing is written', () => {
  const file = exported('bomb.zip', BOOK, [['big.png', Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024)]]);
  const out = path.join(tmp, 'bomb');
  const r = run(['import', file, '-o', out]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, new RegExp(`inflates past ${ENTRY_CAP_MB} MB`));
  assert.ok(!fs.existsSync(out));
});

test('20,000 pages are cut by the work meter, under 1 s', () => {
  const book = { book: { id: 1, name: 'Many', chapters: [], pages: Array.from({ length: 20_000 }, (_, i) => ({ id: i + 1, name: `p${i}`, priority: i, markdown: '' })) } };
  const file = exported('many.zip', book);
  const budget = Buffer.byteLength(JSON.stringify(book)) + 200 * 64;
  const got = underBudget(1000, () => importBookStack(file, path.join(tmp, 'many'), { limits: { budget } }));
  const cut = got.notices.find((n) => n.code === 'import_work_spent');
  assert.ok(cut?.count > 0, flat(got.notices));
  assert.ok(got.docs.length > 0 && got.docs.length < 20_000, String(got.docs.length));
});

test('a zip with no data.json is refused, exit 2', () => {
  const file = path.join(tmp, 'other.zip');
  fs.writeFileSync(file, zip([{ name: 'readme.txt', data: 'hi' }]));
  const r = run(['import', file, '-o', path.join(tmp, 'other')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no data\.json/);
});
