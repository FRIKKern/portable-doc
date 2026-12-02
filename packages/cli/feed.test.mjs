import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const para = (text) => ({ type: 'paragraph', text });

/** A folder of five docs: three dated (one a draft), one undated, one with only a heading for its title. */
function blog() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feed-'));
  const put = (name, doc) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  };
  put('old.json', { title: 'Tom & Jerry <live>', meta: { date: '2026-01-05' }, blocks: [para('Cats & "mice" <b>chase</b>.')] });
  put("2026/it's-new.json", { meta: { published: '2026-11-30T09:30:00Z', updated: '2026-12-01' }, blocks: [{ type: 'heading', level: 1, text: 'Fresh start' }, para('The newest post.')] });
  put('draft.json', { title: 'Not yet', meta: { date: '2026-12-02', draft: true }, blocks: [para('Hidden.')] });
  put('notes.json', { title: 'Undated', meta: {}, blocks: [para('No date here.')] });
  return dir;
}

const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const all = (s, re) => [...s.matchAll(re)].map((m) => m[1]);

test('feed writes an Atom feed of the dated, non-draft docs, newest first, every text escaped', async () => {
  const dir = blog();
  const r = await call(['feed', dir, '--base-url', 'https://example.org/blog', '--title', 'News & notes']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, `${path.join(dir, 'notes.json')}: no ISO meta.date or meta.published, left out of the feed\n`);
  assert.match(r.stdout, /^<\?xml version="1.0" encoding="utf-8"\?>\n<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">\n  <title>News &amp; notes<\/title>\n  <id>https:\/\/example.org\/blog\/<\/id>/);
  assert.match(r.stdout, /\n  <updated>2026-12-01T00:00:00Z<\/updated>\n/, 'the feed is as new as its newest update');
  const entries = all(r.stdout, /<entry>([\s\S]*?)<\/entry>/g);
  assert.equal(entries.length, 2, 'the draft and the undated doc are left out');
  assert.deepEqual(entries.map((e) => unxml(all(e, /<title>(.*?)<\/title>/g)[0])), ['Fresh start', 'Tom & Jerry <live>']);
  assert.match(entries[0], /<title>Fresh start<\/title>/, 'the first heading is the title of a doc with none');
  assert.match(entries[0], /<link href="https:\/\/example.org\/blog\/2026\/it&apos;s-new.html"\/>/);
  assert.match(entries[0], /<id>tag:example.org,2026:\/blog\/2026\/it&apos;s-new.html<\/id>/);
  assert.match(entries[0], /<published>2026-11-30T09:30:00Z<\/published>\n    <updated>2026-12-01T00:00:00Z<\/updated>/);
  assert.match(entries[1], /<title>Tom &amp; Jerry &lt;live&gt;<\/title>/);
  assert.match(entries[1], /<summary>Cats &amp; &quot;mice&quot; &lt;b&gt;chase&lt;\/b&gt;.<\/summary>/);
  assert.match(entries[1], /<published>2026-01-05T00:00:00Z<\/published>\n    <updated>2026-01-05T00:00:00Z<\/updated>/);
  assert.ok(!r.stdout.includes('Hidden') && !r.stdout.includes('Undated'));

  const one = await call(['feed', dir, '--base-url', 'https://example.org/blog', '--limit', '1', '--ext', '.htm']);
  assert.equal(all(one.stdout, /<entry>([\s\S]*?)<\/entry>/g).length, 1);
  assert.match(one.stdout, /it&apos;s-new.htm"/);
});

test('feed --format json writes the same entries as JSON Feed 1.1, to -o', async () => {
  const dir = blog();
  const out = path.join(dir, 'feed.json');
  const r = await call(['feed', dir, '--base-url', 'http://example.org/blog/', '--format', 'json', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr.split('\n').filter(Boolean).length, 1, r.stderr);
  const feed = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(feed.version, 'https://jsonfeed.org/version/1.1');
  assert.equal(feed.home_page_url, 'http://example.org/blog/');
  assert.equal(feed.title, path.basename(dir));
  assert.deepEqual(feed.items.map((i) => [i.title, i.url, i.date_published]), [
    ['Fresh start', "http://example.org/blog/2026/it's-new.html", '2026-11-30T09:30:00Z'],
    ['Tom & Jerry <live>', 'http://example.org/blog/old.html', '2026-01-05T00:00:00Z'],
  ]);
  assert.equal(feed.items[1].summary, 'Cats & "mice" <b>chase</b>.');
  assert.equal(feed.items[1].content_text, feed.items[1].summary);
  assert.equal(feed.items[0].date_modified, '2026-12-01T00:00:00Z');

  const again = await call(['feed', dir, '--base-url', 'http://example.org/blog/', '--format', 'json', '-o', out]);
  assert.equal(again.status, 0, `the feed it wrote is not read back as a doc: ${again.stderr}`);
});

test('feed needs one folder and an http or https --base-url', async () => {
  const dir = blog();
  for (const [args, words] of [
    [[dir], /give --base-url/],
    [[dir, '--base-url', 'ftp://example.org/'], /--base-url takes an http or https address, not "ftp:\/\/example.org\/"/],
    [[dir, '--base-url', 'example.org'], /--base-url takes an http or https address/],
    [['--base-url', 'https://example.org/'], /give one folder of docs/],
    [[dir, '--base-url', 'https://example.org/', '--format', 'rss'], /--format takes atom or json/],
    [[dir, '--base-url', 'https://example.org/', '--limit', '0'], /--limit takes a whole number from 1/],
  ]) {
    const r = await call(['feed', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
    assert.match(r.stderr, words);
  }
});
