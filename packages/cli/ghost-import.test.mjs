import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importGhostExport, isGhost, readGhost } from './ghost-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-ghost-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const exported = (data) => JSON.stringify({ db: [{ meta: { exported_on: 1705312200000, version: '5.80.0' }, data }] });

// Synthetic: a Ghost export of two published posts, a draft, a scheduled post and a page.
const post = (x) => ({ type: 'post', status: 'published', lexical: '{"root":{"children":[]}}', ...x });
const BLOG = {
  posts: [
    post({ id: 'p1', title: 'Tides & moons', slug: 'tides', html: '<p>The <strong>moon</strong> pulls.</p><figure class="kg-card kg-image-card"><img src="__GHOST_URL__/content/images/moon.jpg" alt="The moon"></figure>', custom_excerpt: 'Why the sea  moves.', published_at: '2024-01-15T09:30:00.000Z', updated_at: '2024-01-16T10:00:00.000Z' }),
    post({ id: 'p2', title: 'Buoys', slug: 'buoys', html: '<h2>Red</h2><p>See <a href="__GHOST_URL__/tides/">tides</a>.</p><img src="https://cdn.example/buoy.png" alt="">', published_at: '2024-02-01T08:00:00.000Z' }),
    post({ id: 'p3', title: 'Draft on knots', slug: 'knots', status: 'draft', html: '<p>First thoughts.</p>', published_at: null, updated_at: '2024-03-01T12:00:00.000Z' }),
    post({ id: 'p4', title: 'Soon', slug: 'soon', status: 'scheduled', html: '<p>Later.</p>', published_at: '2030-01-01T00:00:00.000Z' }),
    post({ id: 'p5', title: 'About', slug: 'about', type: 'page', html: '<h2>Who</h2><p>We sail.</p>', published_at: '2023-12-01T12:00:00.000Z' }),
  ],
  tags: [
    { id: 't1', name: 'Sea', slug: 'sea' },
    { id: 't2', name: 'Moon', slug: 'moon' },
  ],
  posts_tags: [
    { post_id: 'p1', tag_id: 't2', sort_order: 1 },
    { post_id: 'p1', tag_id: 't1', sort_order: 0 },
    { post_id: 'p3', tag_id: 't1', sort_order: 0 },
  ],
  users: [
    { id: 'u1', name: 'Ada', slug: 'ada' },
    { id: 'u2', name: 'Bo', slug: 'bo' },
  ],
  posts_authors: [
    { post_id: 'p1', author_id: 'u2', sort_order: 1 },
    { post_id: 'p1', author_id: 'u1', sort_order: 0 },
    { post_id: 'p2', author_id: 'u1', sort_order: 0 },
    { post_id: 'p5', author_id: 'u2', sort_order: 0 },
  ],
};

test('a Ghost export imports one doc per post under posts/, drafts/ and pages/, with its meta and html as blocks', () => {
  const file = path.join(tmp, 'ghost.json');
  fs.writeFileSync(file, exported(BLOG));
  assert.ok(isGhost(file));
  const out = path.join(tmp, 'out');
  const r = run(['import', file, '-o', out, '--base-url', 'https://blog.example/']);
  assert.equal(r.status, 0, r.stderr);
  const tides = json(path.join(out, 'posts', 'tides.json'));
  assert.equal(tides.title, 'Tides & moons');
  assert.deepEqual(tides.meta, { date: '2024-01-15T09:30:00Z', updated: '2024-01-16T10:00:00Z', tags: ['Sea', 'Moon'], author: ['Ada', 'Bo'], status: 'published', excerpt: 'Why the sea moves.' });
  assert.equal(tides.blocks[0].type, 'paragraph');
  assert.ok(JSON.stringify(tides).includes('https://blog.example/content/images/moon.jpg'), '__GHOST_URL__ is the --base-url');
  assert.ok(!JSON.stringify(tides).includes('__GHOST_URL__'));
  const buoys = json(path.join(out, 'posts', 'buoys.json'));
  assert.equal(buoys.meta.author, 'Ada', 'one author is a string');
  assert.equal(buoys.blocks[0].type, 'heading');
  assert.ok(JSON.stringify(buoys).includes('https://cdn.example/buoy.png'), 'an image keeps its address');
  const draft = json(path.join(out, 'drafts', 'knots.json'));
  assert.deepEqual(draft.meta, { updated: '2024-03-01T12:00:00Z', tags: ['Sea'], status: 'draft' });
  assert.equal(json(path.join(out, 'drafts', 'soon.json')).meta.status, 'scheduled');
  const page = json(path.join(out, 'pages', 'about.json'));
  assert.equal(page.title, 'About');
  assert.equal(page.meta.author, 'Bo');
  for (const doc of ['posts/tides.json', 'posts/buoys.json', 'drafts/knots.json', 'drafts/soon.json', 'pages/about.json']) assert.equal(run(['validate', path.join(out, doc)]).status, 0, doc);

  const only = path.join(tmp, 'published');
  const p = run(['import', file, '-o', only, '--published-only']);
  assert.equal(p.status, 0, p.stderr);
  assert.ok(!fs.existsSync(path.join(only, 'drafts')), 'no drafts with --published-only');
  assert.match(p.stderr, /ghost_posts_left_out at posts: not published: 1 draft post, 1 scheduled post/);
  assert.ok(JSON.stringify(json(path.join(only, 'posts', 'tides.json'))).includes('"/content/images/moon.jpg"'), 'a path from the site root with no --base-url');
  assert.match(p.stderr, /ghost_url_site_relative at posts: 2 __GHOST_URL__ address\(es\) kept as paths from the site's root/);
  assert.equal(run(['import', path.join(here, 'README.md'), '--base-url', 'https://blog.example']).status, 2, '--base-url goes with a Ghost export');
  assert.equal(run(['import', file, '-o', path.join(tmp, 'bad'), '--base-url', 'file:///etc']).status, 2, '--base-url is an http or https address');
});

test('nothing is fetched and nothing outside the export is read', () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => {
    calls++;
    throw new Error('fetched');
  };
  try {
    const file = path.join(tmp, 'fetch.json');
    fs.writeFileSync(file, exported({ ...BLOG, posts: [post({ id: 'x', slug: 'x', title: 'X', html: '<img src="__GHOST_URL__/a.png"><img src="file:///etc/passwd"><a href="https://blog.example/">x</a>' })] }));
    const io = { out: '', err: '', stdout: (s) => (io.out += s), stderr: (s) => (io.err += s) };
    assert.equal(importGhostExport(file, path.join(tmp, 'fetch-out'), { baseUrl: 'https://blog.example' }, io), 0, io.err);
    assert.equal(calls, 0, 'no address was fetched');
    assert.ok(!JSON.stringify(json(path.join(tmp, 'fetch-out', 'posts', 'x.json'))).includes('root:'), 'no file read');
  } finally {
    globalThis.fetch = real;
  }
  assert.match(readGhost('{"db":[{"data":{}}]}').error.message, /not a Ghost export/);
  assert.match(readGhost('{"db":').error.message, /not JSON/);
});

test('hostile exports are cut by the work meter under 1 s: 100,000 posts, a huge html field, deep lexical nesting', () => {
  const many = exported({ posts: Array.from({ length: 100_000 }, (_, i) => ({ id: `p${i}`, title: 't', slug: 't', status: 'published', html: '' })) });
  const cut = underBudget(1000, () => readGhost(many));
  assert.ok(cut.notices.some((n) => n.code === 'import_work_spent'), 'the meter cut the posts');
  assert.ok(cut.docs.length < 10_000);

  const huge = exported({ posts: [post({ id: 'h', title: 'Huge', slug: 'huge', html: '<p>word</p>'.repeat(3_000_000) })] });
  const big = underBudget(1000, () => readGhost(huge));
  assert.equal(big.docs[0].doc.title, 'Huge');
  assert.ok(big.docs[0].notices.some((n) => n.code === 'import_work_spent'));

  const deep = `{"db":[{"data":{"posts":[{"id":"d","title":"Deep","slug":"deep","status":"published","html":"<p>hi</p>","lexical":${'['.repeat(100_000)}${']'.repeat(100_000)}}]}}]}`;
  const nested = underBudget(1000, () => readGhost(deep));
  assert.ok(nested.error || nested.docs[0].doc.title === 'Deep', 'deep lexical is never walked');
});
