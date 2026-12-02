import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// feed: a folder of docs as an Atom or JSON Feed, dated non-draft docs only, newest first.

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feed-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: tmp, encoding: 'utf8' });

const posts = path.join(tmp, 'posts');
fs.mkdirSync(path.join(posts, 'notes'), { recursive: true });
const put = (name, doc) => fs.writeFileSync(path.join(posts, name), JSON.stringify(doc));
put('first.json', { title: 'Tom & Jerry <3', meta: { date: '2026-11-01' }, blocks: [{ type: 'paragraph', text: 'Cats "and" mice & more.' }] });
put('notes/second.json', { meta: { published: '2026-12-01T09:30:00Z', updated: '2026-12-02' }, blocks: [{ type: 'heading', level: 1, text: 'Second <post>' }, { type: 'paragraph', text: 'Newer words.' }] });
put('draft.json', { title: 'Not yet', meta: { date: '2026-12-02', draft: true }, blocks: [{ type: 'paragraph', text: 'Hidden.' }] });
put('undated.json', { title: 'No date', blocks: [{ type: 'paragraph', text: 'Left out.' }] });

const all = (s, re) => [...s.matchAll(re)].map((m) => m[1]);

test('an Atom feed of the two dated, non-draft docs, newest first, with escaped titles, summaries and links', () => {
  const r = run(['feed', 'posts', '--base-url', 'https://example.org/blog', '--title', 'News & notes']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, 'undated.json: no meta.date or meta.published, left out of the feed\n');
  const out = r.stdout;
  assert.match(out, /^<\?xml version="1.0" encoding="utf-8"\?>\n<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">\n  <title>News &amp; notes<\/title>\n  <id>https:\/\/example.org\/blog\/<\/id>/);
  assert.match(out, /<\/feed>\n$/);
  const entries = all(out, /<entry>([\s\S]*?)<\/entry>/g);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map((e) => e.match(/<title>(.*)<\/title>/)[1]), ['Second &lt;post&gt;', 'Tom &amp; Jerry &lt;3']);
  assert.deepEqual(entries.map((e) => e.match(/<link rel="alternate" href="([^"]*)"\/>/)[1]), ['https://example.org/blog/notes/second.html', 'https://example.org/blog/first.html']);
  assert.deepEqual(entries.map((e) => e.match(/<id>(.*)<\/id>/)[1]), ['tag:example.org,2000:/blog/notes/second.html', 'tag:example.org,2000:/blog/first.html']);
  assert.match(entries[0], /<published>2026-12-01T09:30:00Z<\/published>\n    <updated>2026-12-02T00:00:00Z<\/updated>/);
  assert.match(entries[1], /<published>2026-11-01T00:00:00Z<\/published>\n    <updated>2026-11-01T00:00:00Z<\/updated>/);
  assert.match(entries[1], /<summary>Cats &quot;and&quot; mice &amp; more.<\/summary>/);
  assert.match(out, /\n  <updated>2026-12-02T00:00:00Z<\/updated>\n/, 'the feed is as new as its newest entry');
  assert.doesNotMatch(out, /Not yet|No date|<content/);
});

test('--format json writes the same entries as a JSON Feed 1.1, and -o writes a file', () => {
  const file = path.join(tmp, 'feed.json');
  const r = run(['feed', 'posts', '--base-url=http://example.org', '--format', 'json', '--ext', '.htm', '-o', file]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /^undated\.json: no meta\.date or meta\.published, left out of the feed\n.*feed\.json: 2 entries from 4 docs\n$/);
  const feed = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(feed.version, 'https://jsonfeed.org/version/1.1');
  assert.equal(feed.title, 'posts');
  assert.equal(feed.home_page_url, 'http://example.org/');
  assert.deepEqual(feed.items.map((i) => [i.title, i.url, i.date_published, i.date_modified]), [
    ['Second <post>', 'http://example.org/notes/second.htm', '2026-12-01T09:30:00Z', '2026-12-02T00:00:00Z'],
    ['Tom & Jerry <3', 'http://example.org/first.htm', '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z'],
  ]);
  assert.equal(feed.items[1].summary, 'Cats "and" mice & more.');
  assert.equal(feed.items[1].content_text, feed.items[1].summary);
});

test('--limit keeps the newest entries', () => {
  const r = run(['feed', 'posts', '--base-url', 'https://example.org', '--format', 'json', '--limit', '1']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).items.map((i) => i.title), ['Second <post>']);
});

test('a missing or non-http --base-url, a bad --format or --limit, and no folder are usage errors', () => {
  for (const [args, said] of [
    [['feed', 'posts'], /give the site the pages live under/],
    [['feed', 'posts', '--base-url', 'ftp://example.org'], /--base-url takes an http or https URL/],
    [['feed', 'posts', '--base-url', 'example.org'], /--base-url takes an http or https URL/],
    [['feed', 'posts', '--base-url', 'https://example.org', '--format', 'rss'], /--format takes atom or json/],
    [['feed', 'posts', '--base-url', 'https://example.org', '--limit', '0'], /--limit takes a whole number/],
    [['feed', '--base-url', 'https://example.org'], /one folder/],
    [['feed', 'posts/first.json', '--base-url', 'https://example.org'], /is not a folder/],
  ]) {
    const r = run(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
    assert.match(r.stderr, said);
  }
});
