import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importGhost, isGhostExport, readGhost } from './ghost-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-ghost-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const kinds = (doc) => doc.blocks.map((b) => b.type);

const post = (id, fields) => ({ id, uuid: `u-${id}`, type: 'post', status: 'published', lexical: '{"root":{"children":[]}}', ...fields });
const data = {
  posts: [
    post('p1', { title: 'Tides & moons', slug: 'tides', published_at: '2024-01-15T09:30:00.000Z', updated_at: '2024-02-01T10:00:00.000Z', custom_excerpt: 'Why water climbs.', html: '<h2>High water</h2><p>The <strong>moon</strong> pulls. <a href="__GHOST_URL__/moons/">Moons</a></p><img src="__GHOST_URL__/content/images/tide.png" alt="A tide">' }),
    post('p2', { title: 'Second', slug: 'second', published_at: '2024-01-16T10:00:00.000Z', html: '<p>Two.</p><ul><li>a</li><li>b</li></ul>' }),
    post('p3', { title: 'Half done', slug: 'half-done', status: 'draft', published_at: null, html: '<p>Not yet.</p>' }),
    post('p4', { title: 'About', slug: 'about', type: 'page', published_at: '2023-12-01T00:00:00.000Z', html: '<p>Who we are.</p>' }),
  ],
  tags: [{ id: 't1', name: 'sea' }, { id: 't2', name: 'moon' }],
  posts_tags: [{ post_id: 'p1', tag_id: 't2', sort_order: 1 }, { post_id: 'p1', tag_id: 't1', sort_order: 0 }, { post_id: 'p2', tag_id: 't1', sort_order: 0 }],
  users: [{ id: 'u1', name: 'Ada' }, { id: 'u2', name: 'Grace' }],
  posts_authors: [{ post_id: 'p1', author_id: 'u1', sort_order: 0 }, { post_id: 'p1', author_id: 'u2', sort_order: 1 }, { post_id: 'p2', author_id: 'u2', sort_order: 0 }],
};
const exported = JSON.stringify({ db: [{ meta: { exported_on: 1700000000000, version: '5.0.0' }, data }] });
const file = path.join(tmp, 'ghost.json');
fs.writeFileSync(file, exported);

test('a Ghost export imports one doc per post: posts, drafts/ and pages/, with title, ISO dates, tags, authors and the html as blocks', () => {
  assert.equal(isGhostExport(file), true);
  const docFile = path.join(tmp, 'doc.json');
  fs.writeFileSync(docFile, '{"blocks":[]}');
  assert.equal(isGhostExport(docFile), false, 'a doc is not an export');
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched++;
    throw new Error('no fetch');
  };
  let got;
  try {
    got = importGhost(file, path.join(tmp, 'out'), { baseUrl: 'https://blog.example/' });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(fetched, 0, 'nothing is fetched');
  assert.equal(got.error, undefined);
  const out = (...p) => json(path.join(tmp, 'out', ...p));
  const tides = out('tides.json');
  assert.equal(tides.title, 'Tides & moons');
  assert.equal(tides.meta.date, '2024-01-15T09:30:00Z');
  assert.equal(tides.meta.updated, '2024-02-01T10:00:00Z');
  assert.deepEqual(tides.meta.tags, ['sea', 'moon']);
  assert.deepEqual(tides.meta.author, ['Ada', 'Grace']);
  assert.equal(tides.meta.status, 'published');
  assert.equal(tides.meta.excerpt, 'Why water climbs.');
  assert.deepEqual(kinds(tides), ['heading', 'paragraph', 'image']);
  const text = JSON.stringify(tides);
  assert.ok(text.includes('https://blog.example/moons/') && text.includes('https://blog.example/content/images/tide.png'), '__GHOST_URL__ is the base url');
  assert.ok(!text.includes('__GHOST_URL__'));
  const second = out('second.json');
  assert.equal(second.meta.author, 'Grace');
  assert.deepEqual(kinds(second), ['paragraph', 'list']);
  const draft = out('drafts', 'half-done.json');
  assert.equal(draft.meta.status, 'draft');
  assert.equal(draft.meta.date, undefined);
  assert.equal(out('pages', 'about.json').title, 'About');
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'out')).sort(), ['drafts', 'pages', 'second.json', 'tides.json']);
});

test('without --base-url __GHOST_URL__/path is the site path /path; --published-only leaves drafts out', () => {
  const got = readGhost(exported, { publishedOnly: true });
  assert.deepEqual(got.docs.map((d) => `${d.folder}/${d.name}`), ['/tides', '/second', 'pages/about']);
  const text = JSON.stringify(got.docs[0].doc);
  assert.ok(text.includes('"href":"/moons/"') && text.includes('"src":"/content/images/tide.png"'), text);
  assert.match(readGhost('{"db":[{"data":{}}]}').error.message, /no db\[0\]\.data\.posts/);
  assert.match(readGhost('{"db":[').error.message, /not a Ghost export/);
});

test('import ghost.json -o folder runs from the CLI, and --base-url goes only with a Ghost export', () => {
  const out = path.join(tmp, 'cli');
  const r = run(['import', file, '-o', out, '--base-url', 'https://blog.example', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const said = JSON.parse(r.stdout);
  assert.equal(said.files.length, 4);
  assert.ok(json(path.join(out, 'tides.json')).blocks.length);
  const md = path.join(tmp, 'note.md');
  fs.writeFileSync(md, '# Note\n');
  const wrong = run(['import', md, '--published-only']);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /--published-only goes with a Ghost export/);
});

test('hostile exports are cut by the work meter under 1 s: 100,000 posts, a huge html field, deep lexical nesting', () => {
  const many = JSON.stringify({ db: [{ data: { posts: Array.from({ length: 100_000 }, (_, i) => ({ id: `p${i}`, status: 'published' })) } }] });
  const cut = underBudget(1000, () => readGhost(many));
  assert.ok(cut.docs.length > 0 && cut.docs.length < 100_000, `${cut.docs.length} docs`);
  assert.ok(cut.notices.some((n) => n.code === 'import_work_spent' && n.count === 100_000 - cut.docs.length));

  const huge = JSON.stringify({ db: [{ data: { posts: [{ id: 'h', title: 'Huge', status: 'published', html: `<p>${'word '.repeat(4_000_000)}</p>` }] } }] });
  const long = underBudget(1000, () => readGhost(huge));
  assert.equal(long.docs[0].doc.title, 'Huge');
  assert.ok(long.docs[0].notices.some((n) => n.code === 'import_work_spent'));

  const deep = `{"db":[{"data":{"posts":[{"id":"d","title":"Deep","status":"published","html":"<p>x</p>","mobiledoc":${'{"a":['.repeat(100_000)}1${']}'.repeat(100_000)},"lexical":"${'{\\"c\\":['.repeat(100_000)}"}]}}]}`;
  const nested = underBudget(1000, () => readGhost(deep));
  assert.equal(nested.docs[0].doc.title, 'Deep');
  assert.deepEqual(kinds(nested.docs[0].doc), ['paragraph']);
});
