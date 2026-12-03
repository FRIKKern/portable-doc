import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importGhost, isGhost, readGhost } from './ghost-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-ghost-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const exported = (data) => JSON.stringify({ db: [{ meta: { exported_on: 1705312200000, version: '5.80.0' }, data }] });

// Synthetic: a Ghost export of two published posts, a draft and a page, with tags and authors joined.
const post = (id, title, more) => ({ id, uuid: `u-${id}`, title, slug: title.toLowerCase().replace(/\W+/g, '-'), type: 'post', status: 'published', ...more });
const SITE = {
  posts: [
    post('p1', 'Tides', { html: '<p>The <strong>moon</strong> pulls.</p><figure class="kg-image-card"><img src="__GHOST_URL__/content/images/moon.jpg" alt="Moon"></figure>', lexical: '{"root":{"children":[]}}', published_at: '2024-01-15T09:30:00.000Z', updated_at: '2024-01-16T10:00:00.000Z', custom_excerpt: 'Why the sea moves.' }),
    post('p2', 'Buoys', { html: '<h2>Red</h2><p>Port side, <a href="https://sea.example/buoys">see</a>.</p>', published_at: '2024-02-01 08:00:00', updated_at: '2024-02-01 08:00:00' }),
    post('p3', 'Next storm', { html: '<p>Not yet.</p>', status: 'draft', published_at: null, updated_at: '2024-03-01T12:00:00.000Z' }),
    post('p4', 'About', { html: '<p>We sail.</p>', type: 'page', published_at: '2023-12-01T12:00:00.000Z' }),
  ],
  tags: [{ id: 't1', name: 'Sea', slug: 'sea' }, { id: 't2', name: 'Moon', slug: 'moon' }],
  posts_tags: [{ post_id: 'p1', tag_id: 't2', sort_order: 1 }, { post_id: 'p1', tag_id: 't1', sort_order: 0 }, { post_id: 'p2', tag_id: 't1', sort_order: 0 }],
  users: [{ id: 'a1', name: 'Ada Sail', slug: 'ada' }, { id: 'a2', name: 'Bo Knot', slug: 'bo' }],
  posts_authors: [{ post_id: 'p1', author_id: 'a1', sort_order: 0 }, { post_id: 'p1', author_id: 'a2', sort_order: 1 }, { post_id: 'p2', author_id: 'a2', sort_order: 0 }],
};

test('a Ghost export imports one doc per post under posts/, drafts/ and pages/, with its meta and html as blocks', () => {
  const file = path.join(tmp, 'ghost.json');
  fs.writeFileSync(file, exported(SITE));
  assert.ok(isGhost(file));
  const out = path.join(tmp, 'out');
  const r = run(['import', file, '-o', out, '--base-url', 'https://blog.example/']);
  assert.equal(r.status, 0, r.stderr);
  const tides = json(path.join(out, 'posts', 'tides.json'));
  assert.equal(tides.title, 'Tides');
  assert.deepEqual(tides.meta, { date: '2024-01-15T09:30:00Z', updated: '2024-01-16T10:00:00Z', status: 'published', tags: ['Sea', 'Moon'], author: ['Ada Sail', 'Bo Knot'], excerpt: 'Why the sea moves.' });
  assert.equal(tides.blocks[0].type, 'paragraph');
  assert.ok(JSON.stringify(tides.blocks).includes('https://blog.example/content/images/moon.jpg'), '__GHOST_URL__ is the --base-url');
  assert.ok(!JSON.stringify(tides).includes('__GHOST_URL__'));
  const buoys = json(path.join(out, 'posts', 'buoys.json'));
  assert.deepEqual(buoys.meta, { date: '2024-02-01T08:00:00Z', updated: '2024-02-01T08:00:00Z', status: 'published', tags: ['Sea'], author: 'Bo Knot' });
  assert.deepEqual(buoys.blocks.map((b) => b.type), ['heading', 'paragraph']);
  const draft = json(path.join(out, 'drafts', 'next-storm.json'));
  assert.deepEqual(draft.meta, { updated: '2024-03-01T12:00:00Z', status: 'draft' });
  const page = json(path.join(out, 'pages', 'about.json'));
  assert.equal(page.title, 'About');
  for (const doc of ['posts/tides.json', 'posts/buoys.json', 'drafts/next-storm.json', 'pages/about.json']) assert.equal(run(['validate', path.join(out, doc)]).status, 0, doc);

  const only = path.join(tmp, 'published');
  const rooted = run(['import', file, '-o', only, '--published-only']);
  assert.equal(rooted.status, 0, rooted.stderr);
  assert.match(rooted.stderr, /ghost_url_rooted at db\[0\]\.data\.posts: 1 post\(s\)/);
  assert.ok(!fs.existsSync(path.join(only, 'drafts')), 'no drafts with --published-only');
  assert.ok(JSON.stringify(json(path.join(only, 'posts', 'tides.json'))).includes('"src":"/content/images/moon.jpg"'), 'the site root with no --base-url');
  assert.equal(run(['import', path.join(here, 'README.md'), '--base-url', 'https://blog.example']).status, 2, '--base-url goes with a Ghost export');
  assert.equal(run(['import', file]).status, 2, '-o is needed');
});

test('no address is fetched and nothing beside the export is read', async () => {
  const calls = [];
  const fetched = globalThis.fetch;
  globalThis.fetch = async (...args) => calls.push(args);
  try {
    const file = path.join(tmp, 'site.json');
    fs.writeFileSync(file, exported({ posts: [post('x', 'Hi', { html: '<img src="__GHOST_URL__/a.png"><img src="file:///etc/passwd"><p><a href="../secret.json">x</a></p>' })] }));
    const got = importGhost(file, path.join(tmp, 'site'), { baseUrl: 'https://blog.example' });
    assert.equal(got.docs.length, 1);
    assert.ok(!JSON.stringify(json(path.join(tmp, 'site', 'posts', 'hi.json'))).includes('root:'), 'no file read');
  } finally {
    globalThis.fetch = fetched;
  }
  assert.equal(calls.length, 0, 'fetch never called');
  assert.match(readGhost('{"db":[{"data":{}}]}').error.message, /not a Ghost export/);
  assert.match(readGhost('{"db":').error.message, /not JSON/);
});

test('hostile exports are cut by the work meter under 1 s: 100,000 posts, a huge html, deep lexical nesting', () => {
  const many = exported({ posts: Array.from({ length: 100_000 }, (_, i) => ({ id: `p${i}`, title: '', slug: '', html: '', status: 'published' })) });
  const cut = underBudget(1000, () => readGhost(many));
  assert.ok(cut.notices.some((n) => n.code === 'import_work_spent' && n.posts > 0), 'the meter cut the posts');
  assert.ok(cut.docs.length < 100_000);

  const huge = exported({ posts: [post('h', 'Huge', { html: '<p>word</p>'.repeat(3_000_000) })] });
  const big = underBudget(1000, () => readGhost(huge));
  assert.equal(big.docs[0].doc.title, 'Huge');
  assert.ok(big.docs[0].notices.some((n) => n.code === 'import_work_spent'));

  const deep = exported({ posts: [post('d', 'Deep', { html: '<div>'.repeat(200_000), lexical: '{"c":['.repeat(200_000) })] });
  const nested = underBudget(1000, () => readGhost(deep));
  assert.equal(nested.docs[0].doc.title, 'Deep');
});
