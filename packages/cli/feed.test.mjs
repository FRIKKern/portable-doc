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

// A blog: two dated posts (one in a subfolder), a dated draft and an undated note.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feed-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const blog = path.join(tmp, 'blog');
fs.mkdirSync(path.join(blog, 'notes'), { recursive: true });
const put = (name, doc) => fs.writeFileSync(path.join(blog, name), JSON.stringify(doc));
put('a.json', { title: 'Tom & Jerry <3', meta: { date: '2026-11-01' }, blocks: [{ type: 'paragraph', text: 'Fish&chips <tag> here.' }] });
put('notes/b.json', { meta: { published: '2026-12-01T09:30:00+01:00', updated: '2026-12-02' }, blocks: [{ type: 'heading', level: 1, text: 'Second "post"' }, { type: 'paragraph', text: 'More words.' }] });
put('draft.json', { title: 'Not yet', meta: { date: '2026-12-05', draft: true }, blocks: [{ type: 'paragraph', text: 'Draft.' }] });
put('undated.json', { title: 'Someday', blocks: [{ type: 'paragraph', text: 'No date.' }] });

const all = (s, re) => [...s.matchAll(re)].map((m) => m[1]);

test('feed writes an Atom feed of the dated, non-draft docs, newest first, every text escaped', async () => {
  const r = await call(['feed', blog, '--base-url', 'https://example.org/blog', '--title', 'News & notes']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, `${path.join(blog, 'undated.json')}: no meta.date or meta.published as an ISO date, left out of the feed\n`);
  assert.match(r.stdout, /^<\?xml version="1.0" encoding="utf-8"\?>\n<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">\n  <title>News &amp; notes<\/title>\n  <id>https:\/\/example.org\/blog\/<\/id>/);
  assert.match(r.stdout, /\n  <updated>2026-12-02T00:00:00Z<\/updated>\n  <author><name>News &amp; notes<\/name><\/author>\n  <entry>/);
  assert.match(r.stdout, /<\/feed>\n$/);
  const entries = all(r.stdout, /<entry>([\s\S]*?)<\/entry>/g);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map((e) => all(e, /<title>(.*)<\/title>/g)[0]), ['Second &quot;post&quot;', 'Tom &amp; Jerry &lt;3']);
  assert.deepEqual(entries.map((e) => all(e, /<link rel="alternate" href="(.*)"\/>/g)[0]), ['https://example.org/blog/notes/b.html', 'https://example.org/blog/a.html']);
  assert.deepEqual(entries.map((e) => all(e, /<id>(.*)<\/id>/g)[0]), ['tag:example.org,2026-12-01:/blog/notes/b.html', 'tag:example.org,2026-11-01:/blog/a.html']);
  assert.match(entries[0], /<published>2026-12-01T08:30:00Z<\/published>\n {4}<updated>2026-12-02T00:00:00Z<\/updated>/);
  assert.match(entries[1], /<published>2026-11-01T00:00:00Z<\/published>\n {4}<updated>2026-11-01T00:00:00Z<\/updated>/);
  assert.deepEqual(entries.map((e) => all(e, /<summary>(.*)<\/summary>/g)[0]), ['Second &quot;post&quot; More words.', 'Fish&amp;chips &lt;tag&gt; here.']);
  assert.ok(!r.stdout.includes('Not yet') && !r.stdout.includes('Someday'), 'the draft and the undated doc are left out');
  assert.ok(!r.stdout.includes('<content'), 'no content without --content');
});

test('feed --format json writes the same entries as a JSON Feed 1.1, and -o, --limit and --ext shape it', async () => {
  const r = await call(['feed', blog, '--base-url', 'http://localhost:8080/', '--format', 'json']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /undated\.json: no meta\.date/);
  const feed = JSON.parse(r.stdout);
  assert.equal(feed.version, 'https://jsonfeed.org/version/1.1');
  assert.equal(feed.title, 'blog');
  assert.equal(feed.home_page_url, 'http://localhost:8080/');
  assert.deepEqual(feed.items, [
    { id: 'tag:localhost,2026-12-01:/notes/b.html', url: 'http://localhost:8080/notes/b.html', title: 'Second "post"', summary: 'Second "post" More words.', content_text: 'Second "post" More words.', date_published: '2026-12-01T08:30:00Z', date_modified: '2026-12-02T00:00:00Z' },
    { id: 'tag:localhost,2026-11-01:/a.html', url: 'http://localhost:8080/a.html', title: 'Tom & Jerry <3', summary: 'Fish&chips <tag> here.', content_text: 'Fish&chips <tag> here.', date_published: '2026-11-01T00:00:00Z' },
  ]);

  const out = path.join(tmp, 'feed.json');
  const one = await call(['feed', blog, '--base-url', 'https://example.org', '--format', 'json', '--limit', '1', '--ext', '/', '-o', out]);
  assert.equal(one.status, 0, one.stderr);
  assert.equal(one.stdout, '');
  assert.match(one.stderr, /feed\.json: 1 entry\n$/);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')).items.map((i) => i.url), ['https://example.org/notes/b/']);
});

test('feed --format json -o into the folder works again on the next run, the feed it wrote not read as a doc', async () => {
  const out = path.join(blog, 'feed.json');
  try {
    const args = ['feed', blog, '--base-url', 'https://example.org', '--format', 'json', '-o', out];
    const first = await call(args);
    assert.equal(first.status, 0, first.stderr);
    const items = JSON.parse(fs.readFileSync(out, 'utf8')).items;
    assert.equal(items.length, 2);
    const second = await call(args);
    assert.equal(second.status, 0, second.stderr);
    assert.doesNotMatch(second.stderr, /not a doc/);
    assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')).items, items);
  } finally {
    fs.rmSync(out, { force: true });
  }
});

test('feed refuses a missing or non-http --base-url, and a file or stdin for the folder, as usage errors', async () => {
  for (const [args, words] of [
    [[blog], /give the address the pages live under with --base-url/],
    [[blog, '--base-url', 'ftp://example.org/'], /--base-url must be an http or https address, not ftp:\/\/example\.org\//],
    [[blog, '--base-url', 'example.org'], /--base-url must be an http or https address/],
    [[path.join(blog, 'a.json'), '--base-url', 'https://example.org/'], /is not a folder/],
    [['-', '--base-url', 'https://example.org/'], /is not a folder/],
    [[blog, '--base-url', 'https://example.org/', '--format', 'rss'], /--format is atom or json/],
    [[blog, '--base-url', 'https://example.org/', '--limit', '0'], /--limit takes a whole number from 1 to 1000000/],
  ]) {
    const r = await call(['feed', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
    assert.match(r.stderr, words, args.join(' '));
    assert.match(r.stderr, /Usage: portable-doc feed <folder> --base-url <url>/, args.join(' '));
  }
});
