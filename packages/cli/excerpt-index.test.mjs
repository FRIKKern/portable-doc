import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const para = (text) => ({ type: 'paragraph', text });

// Four synthetic docs: two dated, one draft, one with tags (keywords, as importers read them).
function site() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excerpt-index-'));
  fs.mkdirSync(path.join(dir, 'posts'));
  const docs = {
    'posts/older.json': { title: 'Older post', meta: { date: '2026-10-01' }, blocks: [para('The first post on the site.')] },
    'posts/newer.json': { title: 'Newer post', meta: { date: '2026-11-20', updated: '2026-11-22', keywords: 'release, guide' }, blocks: [para('What changed in the new release.')] },
    'about.json': { blocks: [{ type: 'heading', level: 1, text: 'About us' }, para('Who we are.')] },
    'draft.json': { title: 'Draft', meta: { date: '2026-12-01', draft: true, tags: ['guide'] }, blocks: [para('Not ready yet.')] },
  };
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  return dir;
}

test('excerpt --index writes the listing newest first, drafts left out, with titles, excerpts, tags and counts', async () => {
  const dir = site();
  const out = path.join(dir, 'index.json');
  const r = await call(['excerpt', dir, '--index', out, '--words', '4']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, `${out}: 3 docs\n`);
  const { docs, tags } = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(tags, undefined);
  assert.deepEqual(docs, [
    { path: 'posts/newer.json', title: 'Newer post', excerpt: 'What changed in the…', date: '2026-11-20', updated: '2026-11-22', tags: ['release', 'guide'], words: 6, minutes: 1, draft: false },
    { path: 'posts/older.json', title: 'Older post', excerpt: 'The first post on…', date: '2026-10-01', updated: null, tags: [], words: 6, minutes: 1, draft: false },
    { path: 'about.json', title: 'About us', excerpt: 'About us Who we…', date: null, updated: null, tags: [], words: 5, minutes: 1, draft: false },
  ]);

  // Run again: the listing it wrote inside the folder is not read as a doc, and the bytes are the same.
  const before = fs.readFileSync(out);
  const again = await call(['excerpt', dir, '--index', out, '--words', '4']);
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(fs.readFileSync(out), before);
});

test('excerpt --index --drafts adds the draft; --by-tag maps each tag to its paths', async () => {
  const dir = site();
  const r = await call(['excerpt', dir, '--index', '-', '--drafts', '--by-tag']);
  assert.equal(r.status, 0, r.stderr);
  const listing = JSON.parse(r.stdout);
  assert.deepEqual(
    listing.docs.map((d) => [d.path, d.draft]),
    [['draft.json', true], ['posts/newer.json', false], ['posts/older.json', false], ['about.json', false]],
  );
  assert.deepEqual(listing.tags, { guide: ['draft.json', 'posts/newer.json'], release: ['posts/newer.json'] });
  assert.equal((await call(['excerpt', dir, '--index', '-', '--drafts', '--by-tag'])).stdout, r.stdout, 'two runs give the same bytes');
});

test('excerpt --drafts or --by-tag without --index, or --index with --json, is a usage error', async () => {
  const dir = site();
  for (const args of [[dir, '--drafts'], [dir, '--by-tag'], [dir, '--index', '-', '--json']]) {
    const r = await call(['excerpt', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
  }
});
