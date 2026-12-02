import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

// feed on a folder of three dated docs (one a draft) and one with no date: two entries, newest first.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feed-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const blog = path.join(tmp, 'blog');
fs.mkdirSync(path.join(blog, 'notes'), { recursive: true });
const para = (text) => ({ type: 'paragraph', text });
const write = (rel, doc) => fs.writeFileSync(path.join(blog, rel), JSON.stringify(doc));
write('tea.json', { title: 'Tea & <cakes>', meta: { date: '2026-11-01' }, blocks: [para('Scones "with" jam & cream <warm>.')] });
write('notes/launch day.json', { meta: { published: '2026-12-01T09:30:00+01:00', updated: '2026-12-02' }, blocks: [{ type: 'heading', level: 1, text: 'We launched' }, para('It is out.')] });
write('secret.json', { title: 'Secret', meta: { date: '2026-12-31', draft: true }, blocks: [para('Not yet.')] });
write('someday.json', { title: 'Someday', blocks: [para('No date.')] });

async function call(args) {
  const out = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: true, stdoutIsTTY: false };
  out.status = await main(['feed', ...args], io).catch((error) => (out.stderr += error.message, 2));
  return out;
}
const all = (s, re) => [...s.matchAll(re)].map((m) => m[1]);

test('an Atom feed of the two dated, non-draft docs, newest first, every text escaped', async () => {
  const r = await call([blog, '--base-url', 'https://example.org/blog', '--title', 'A & B']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^<\?xml version="1.0" encoding="utf-8"\?>\n<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">\n  <title>A &amp; B<\/title>\n  <id>https:\/\/example.org\/blog\/<\/id>/);
  assert.match(r.stdout, /<\/feed>\n$/);
  const entries = all(r.stdout, /<entry>([\s\S]*?)<\/entry>/g);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map((e) => all(e, /<title>([^<]*)<\/title>/g)[0]), ['We launched', 'Tea &amp; &lt;cakes&gt;']);
  assert.match(entries[0], /<link rel="alternate" type="text\/html" href="https:\/\/example.org\/blog\/notes\/launch%20day.html"\/>/);
  assert.match(entries[0], /<id>tag:example.org,2000:\/blog\/notes\/launch%20day<\/id>/);
  assert.match(entries[0], /<published>2026-12-01T08:30:00Z<\/published>\n    <updated>2026-12-02T00:00:00Z<\/updated>/);
  assert.match(entries[1], /<published>2026-11-01T00:00:00Z<\/published>/);
  assert.match(entries[1], /<summary>Scones &quot;with&quot; jam &amp; cream &lt;warm&gt;.<\/summary>/);
  assert.doesNotMatch(r.stdout, /<cakes>|<warm>|Secret|Someday/);
  assert.match(r.stdout, /\n  <updated>2026-12-02T00:00:00Z<\/updated>\n/, 'the feed is as new as its newest entry');
  assert.equal(r.stderr, `${path.join(blog, 'someday.json')}: no meta.date or meta.published, left out of the feed\n`);
});

test('--format json writes the same entries as JSON Feed 1.1, and -o writes the file', async () => {
  const out = path.join(tmp, 'feed.json');
  const r = await call([blog, '--base-url', 'http://example.org', '--format', 'json', '--ext', '/', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /someday\.json: no meta\.date or meta\.published/);
  assert.match(r.stderr, /feed\.json: 2 entries from 4 docs\n$/);
  const feed = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(feed.version, 'https://jsonfeed.org/version/1.1');
  assert.equal(feed.title, 'blog');
  assert.equal(feed.home_page_url, 'http://example.org/');
  assert.deepEqual(feed.items.map((i) => [i.title, i.url, i.date_published]), [
    ['We launched', 'http://example.org/notes/launch%20day/', '2026-12-01T08:30:00Z'],
    ['Tea & <cakes>', 'http://example.org/tea/', '2026-11-01T00:00:00Z'],
  ]);
  assert.equal(feed.items[0].date_modified, '2026-12-02T00:00:00Z');
  assert.equal(feed.items[1].summary, 'Scones "with" jam & cream <warm>.');
  assert.equal(feed.items[1].content_text, feed.items[1].summary);
});

test('--limit keeps the newest', async () => {
  const r = await call([blog, '--base-url', 'https://example.org', '--limit', '1', '--format', 'json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).items.map((i) => i.title), ['We launched']);
});

test('a missing or non-http --base-url is a usage error', async () => {
  for (const args of [[blog], [blog, '--base-url', 'ftp://example.org'], [blog, '--base-url', 'example.org']]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /^portable-doc feed: [^\n]*--base-url/);
  }
});
