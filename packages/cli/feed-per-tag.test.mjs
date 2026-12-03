import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

// Four dated docs tagged a, a and b, b, and none; a draft tagged a stays out of every feed.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feed-per-tag-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const blog = path.join(tmp, 'blog');
fs.mkdirSync(blog);
const put = (name, title, meta) => fs.writeFileSync(path.join(blog, name), JSON.stringify({ title, meta, blocks: [{ type: 'paragraph', text: `${title} words.` }] }));
put('one.json', 'One', { date: '2026-11-01', tags: ['a'] });
put('two.json', 'Two', { date: '2026-11-15', tags: ['a', ' b '] });
put('three.json', 'Three', { date: '2026-12-01', tags: ['b'] });
put('four.json', 'Four', { date: '2026-11-20' });
put('draft.json', 'Draft', { date: '2026-12-05', tags: ['a'], draft: true });

const read = (file) => fs.readFileSync(file, 'utf8');
const titles = (atom) => [...atom.matchAll(/<entry>\s*<title>(.*)<\/title>/g)].map((m) => m[1]);
const base = ['feed', blog, '--base-url', 'https://example.org/blog', '--title', 'Notes'];

test('feed --per-tag writes the main feed and feeds/<tag>.xml beside it, each newest first, untagged and drafts in no tag feed', async () => {
  const out = path.join(tmp, 'atom');
  const feed = path.join(out, 'feed.xml');
  const r = await call([...base, '-o', feed, '--per-tag']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, `${feed}: 4 entries\n${path.join(out, 'feeds', 'a.xml')}: 2 entries\n${path.join(out, 'feeds', 'b.xml')}: 2 entries\n`);
  assert.deepEqual(fs.readdirSync(path.join(out, 'feeds')).sort(), ['a.xml', 'b.xml']);
  assert.deepEqual(titles(read(feed)), ['Three', 'Four', 'Two', 'One']);
  const a = read(path.join(out, 'feeds', 'a.xml'));
  const b = read(path.join(out, 'feeds', 'b.xml'));
  assert.deepEqual(titles(a), ['Two', 'One']);
  assert.deepEqual(titles(b), ['Three', 'Two']);
  assert.match(a, /\n {2}<title>Notes — a<\/title>\n {2}<id>https:\/\/example\.org\/blog\/#tag-a<\/id>\n {2}<link rel="alternate" href="https:\/\/example\.org\/blog\/"\/>\n {2}<updated>2026-11-15T00:00:00Z<\/updated>\n {2}<author><name>Notes<\/name><\/author>\n/);
  const whole = read(feed);
  assert.match(whole, /\n {2}<id>https:\/\/example\.org\/blog\/<\/id>\n/, 'the main feed keeps its id');

  const again = await call([...base, '-o', feed, '--per-tag']);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(read(feed), whole, 'two runs give the same bytes');
  assert.equal(read(path.join(out, 'feeds', 'a.xml')), a, 'two runs give the same bytes');
  assert.equal(read(path.join(out, 'feeds', 'b.xml')), b, 'two runs give the same bytes');
});

test('feed --per-tag --format json writes .json feeds, and a second run into the folder does not read them as docs', async () => {
  const feed = path.join(blog, 'feed.json');
  const args = [...base, '--format', 'json', '-o', feed, '--per-tag', '--limit', '1'];
  try {
    const first = await call(args);
    assert.equal(first.status, 0, first.stderr);
    assert.deepEqual(fs.readdirSync(path.join(blog, 'feeds')).sort(), ['a.json', 'b.json']);
    const a = JSON.parse(read(path.join(blog, 'feeds', 'a.json')));
    assert.equal(a.title, 'Notes — a');
    assert.deepEqual(a.items.map((i) => i.title), ['Two'], '--limit applies per feed');
    assert.deepEqual(JSON.parse(read(path.join(blog, 'feeds', 'b.json'))).items.map((i) => i.title), ['Three']);
    const bytes = [feed, path.join(blog, 'feeds', 'a.json'), path.join(blog, 'feeds', 'b.json')].map(read);
    const second = await call(args);
    assert.equal(second.status, 0, second.stderr);
    assert.doesNotMatch(second.stderr, /not a doc/);
    assert.deepEqual([feed, path.join(blog, 'feeds', 'a.json'), path.join(blog, 'feeds', 'b.json')].map(read), bytes);
  } finally {
    fs.rmSync(feed, { force: true });
    fs.rmSync(path.join(blog, 'feeds'), { recursive: true, force: true });
  }
});

test('feed --per-tag --tags a writes only the a feed', async () => {
  const out = path.join(tmp, 'only');
  const r = await call([...base, '-o', path.join(out, 'feed.xml'), '--per-tag', '--tags', 'a']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(path.join(out, 'feeds')), ['a.xml']);
  assert.deepEqual(titles(read(path.join(out, 'feeds', 'a.xml'))), ['Two', 'One']);
});

test('feed --per-tag names files by slug, -2 when two tags slug alike, tag when a tag has no letters', async () => {
  const dir = path.join(tmp, 'clash');
  fs.mkdirSync(dir);
  const doc = (tags) => JSON.stringify({ title: 'Post', meta: { date: '2026-12-01', tags }, blocks: [{ type: 'paragraph', text: 'Words.' }] });
  fs.writeFileSync(path.join(dir, 'p.json'), doc(['C++', 'c', '?!', 'Release Notes']));
  const out = path.join(tmp, 'clash-out');
  const r = await call(['feed', dir, '--base-url', 'https://example.org/', '-o', path.join(out, 'feed.xml'), '--per-tag']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(path.join(out, 'feeds')).sort(), ['c-2.xml', 'c.xml', 'release-notes.xml', 'tag.xml']);
  assert.match(read(path.join(out, 'feeds', 'c.xml')), /<title>clash — C\+\+<\/title>/);
  assert.match(read(path.join(out, 'feeds', 'c-2.xml')), /<title>clash — c<\/title>/);
});

test('feed --per-tag needs -o, and --tags needs --per-tag', async () => {
  for (const [args, words] of [
    [['--per-tag'], /--per-tag writes its feeds beside the main feed; give it a file with -o/],
    [['--per-tag', '-o', '-'], /--per-tag writes its feeds beside the main feed/],
    [['-o', path.join(tmp, 'x.xml'), '--tags', 'a'], /--tags picks the --per-tag feeds; give --per-tag too/],
    [['-o', path.join(tmp, 'x.xml'), '--per-tag', '--tags', ' , '], /--tags names the tags, comma-separated/],
  ]) {
    const r = await call([...base, ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, words, args.join(' '));
  }
});
