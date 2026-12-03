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
const ghost = (data) => JSON.stringify({ db: [{ meta: { exported_on: 1705312200000, version: '5.80.0' }, data }] });

// Synthetic: a Ghost export of two published posts, a draft and a page, with tags and authors joined.
const BLOG = ghost({
  posts: [
    {
      id: 'p1', title: 'Tides & moons', slug: 'tides', type: 'post', status: 'published', custom_excerpt: ' Why the  sea moves. ',
      html: '<p>The <strong>moon</strong> pulls.</p><figure class="kg-card kg-image-card"><img src="__GHOST_URL__/content/images/moon.jpg" alt="The moon"></figure><p>See <a href="__GHOST_URL__/about/">about</a>.</p>',
      lexical: '{"root":{"children":[]}}', published_at: '2024-01-15T09:30:00.000Z', updated_at: '2024-01-16T10:00:00.000Z',
    },
    { id: 'p2', title: 'Buoys', slug: 'buoys', type: 'post', status: 'published', html: '<h2>Red</h2><p>Port side.</p><p><img src="https://cdn.example/buoy.png" alt="A buoy"></p>', published_at: '2024-02-01T08:00:00.000Z', updated_at: '2024-02-01T08:00:00.000Z' },
    { id: 'p3', title: 'Draft on knots', slug: 'knots', type: 'post', status: 'draft', html: '<p>Bowline first.</p>', published_at: null, updated_at: '2024-03-01T12:00:00.000Z' },
    { id: 'p4', title: 'About', slug: 'about', type: 'page', status: 'published', html: '<p>We sail.</p>', published_at: '2023-12-01T12:00:00.000Z', updated_at: '2023-12-01T12:00:00.000Z' },
  ],
  tags: [{ id: 't1', name: 'Sea', slug: 'sea' }, { id: 't2', name: 'Moon', slug: 'moon' }],
  posts_tags: [{ post_id: 'p1', tag_id: 't2', sort_order: 1 }, { post_id: 'p1', tag_id: 't1', sort_order: 0 }, { post_id: 'p2', tag_id: 't1', sort_order: 0 }],
  users: [{ id: 'u1', name: 'Ada', slug: 'ada' }, { id: 'u2', name: 'Bo', slug: 'bo' }],
  posts_authors: [{ post_id: 'p1', author_id: 'u1', sort_order: 0 }, { post_id: 'p1', author_id: 'u2', sort_order: 1 }, { post_id: 'p2', author_id: 'u2', sort_order: 0 }, { post_id: 'p3', author_id: 'u1', sort_order: 0 }],
});

test('a Ghost export imports one doc per post under posts/, drafts/ and pages/, with its meta and its html as blocks', () => {
  const file = path.join(tmp, 'blog.json');
  fs.writeFileSync(file, BLOG);
  assert.ok(isGhost(file));
  const out = path.join(tmp, 'out');
  const r = run(['import', file, '-o', out, '--base-url', 'https://blog.example/']);
  assert.equal(r.status, 0, r.stderr);
  const post = json(path.join(out, 'posts', 'tides.json'));
  assert.equal(post.title, 'Tides & moons');
  assert.deepEqual(post.meta, { date: '2024-01-15T09:30:00Z', updated: '2024-01-16T10:00:00Z', status: 'published', tags: ['Sea', 'Moon'], author: ['Ada', 'Bo'], excerpt: 'Why the sea moves.' });
  assert.equal(post.blocks[0].type, 'paragraph');
  const said = JSON.stringify(post);
  assert.ok(said.includes('https://blog.example/content/images/moon.jpg'), said);
  assert.ok(said.includes('https://blog.example/about/'), said);
  assert.ok(!said.includes('__GHOST_URL__'), 'every __GHOST_URL__ is the base address');
  const buoys = json(path.join(out, 'posts', 'buoys.json'));
  assert.deepEqual(buoys.meta, { date: '2024-02-01T08:00:00Z', updated: '2024-02-01T08:00:00Z', status: 'published', tags: ['Sea'], author: 'Bo' });
  assert.equal(buoys.blocks[0].type, 'heading');
  assert.ok(JSON.stringify(buoys).includes('https://cdn.example/buoy.png'), 'an image keeps its address');
  const draft = json(path.join(out, 'drafts', 'knots.json'));
  assert.deepEqual(draft.meta, { updated: '2024-03-01T12:00:00Z', status: 'draft', author: 'Ada' });
  const page = json(path.join(out, 'pages', 'about.json'));
  assert.equal(page.title, 'About');
  assert.equal(page.blocks[0].type, 'paragraph');
  for (const doc of ['posts/tides.json', 'posts/buoys.json', 'drafts/knots.json', 'pages/about.json']) assert.equal(run(['validate', path.join(out, doc)]).status, 0, doc);

  const only = path.join(tmp, 'published');
  const plain = run(['import', file, '-o', only, '--published-only']);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stderr, /ghost_url_relative at db\[0\]\.data\.posts: 1 post\(s\)/);
  assert.ok(!fs.existsSync(path.join(only, 'drafts')), 'no drafts with --published-only');
  const relative = JSON.stringify(json(path.join(only, 'posts', 'tides.json')));
  assert.ok(relative.includes('"/content/images/moon.jpg"') && relative.includes('"/about/"'), `a site path with no --base-url: ${relative}`);
  assert.equal(run(['import', file, '-o', path.join(tmp, 'bad'), '--base-url', 'file:///etc']).status, 2, '--base-url takes http or https');
  assert.equal(run(['import', path.join(here, 'README.md'), '--base-url', 'https://blog.example']).status, 2, '--base-url goes with a Ghost export');
});

test('nothing is fetched and no file but the export is read', () => {
  const file = path.join(tmp, 'fetchless.json');
  fs.writeFileSync(file, BLOG);
  const { fetch } = globalThis;
  const { readFileSync, openSync } = fs;
  const fetched = [];
  const opened = [];
  globalThis.fetch = (url) => fetched.push(String(url));
  fs.readFileSync = (p, ...rest) => (opened.push(String(p)), readFileSync(p, ...rest));
  fs.openSync = (p, ...rest) => (opened.push(String(p)), openSync(p, ...rest));
  try {
    const got = importGhost(file, path.join(tmp, 'fetchless'), { baseUrl: 'https://blog.example' });
    assert.equal(got.docs.length, 4);
  } finally {
    globalThis.fetch = fetch;
    fs.readFileSync = readFileSync;
    fs.openSync = openSync;
  }
  assert.deepEqual(fetched, []);
  assert.deepEqual([...new Set(opened)], [file]);
  assert.match(readGhost('{"db":[{"data":{}}]}').error.message, /not a Ghost export/);
  assert.match(readGhost('{"db":').error.message, /not JSON/);
});

test('hostile exports are cut by the work meter under 1 s: 100,000 posts, a huge html field, deep lexical nesting', () => {
  const many = ghost({ posts: Array.from({ length: 100_000 }, (_, i) => ({ id: `p${i}`, title: '', slug: '', type: 'post', status: 'published', html: '' })) });
  const cut = underBudget(1000, () => readGhost(many));
  assert.ok(cut.notices.some((n) => n.code === 'import_work_spent'), 'the meter cut the posts');
  assert.equal(cut.docs.length, 10_000);

  const huge = ghost({ posts: [{ id: 'h', title: 'Huge', slug: 'huge', status: 'published', html: '<p>word</p>'.repeat(3_000_000) }] });
  const big = underBudget(1000, () => readGhost(huge));
  assert.equal(big.docs[0].doc.title, 'Huge');
  assert.ok(big.docs[0].notices.some((n) => n.code === 'import_work_spent'));

  const depth = 100_000;
  const deep = `{"db":[{"data":{"posts":[{"id":"d","title":"Deep","slug":"deep","status":"published","html":"<p>ok</p>","lexical":${JSON.stringify('{"root":{"children":['.repeat(depth))},"mobiledoc":${'['.repeat(depth)}${']'.repeat(depth)}}]}}]}`;
  const nested = underBudget(1000, () => readGhost(deep));
  assert.equal(nested.docs[0].doc.title, 'Deep');
  assert.equal(nested.docs[0].doc.blocks[0].type, 'paragraph');
});
