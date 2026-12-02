import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importFeed, isFeed } from './feed-import.js';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feed-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const put = (name, text) => {
  const file = path.join(tmp, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const docs = (folder) => Object.fromEntries(fs.readdirSync(folder).sort().map((f) => [f, JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8'))]));

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel><title>Tide notes</title>
<item><title>Low tide &amp; kelp</title><link>https://example.org/low-tide</link><dc:creator>Ada</dc:creator>
<pubDate>Tue, 10 Jun 2025 04:00:00 GMT</pubDate><category>sea</category><category>Kelp</category>
<description>Short.</description>
<content:encoded><![CDATA[<h2>Kelp</h2><p>It <strong>grows</strong> fast.</p><img src="https://example.org/kelp.png" alt="Kelp">]]></content:encoded></item>
<item><title>Low tide &amp; kelp</title><pubDate>Wed, 11 Jun 2025 08:30:00 +0200</pubDate>
<description>&lt;p&gt;Again, see &lt;a href="https://example.org/more"&gt;more&lt;/a&gt;.&lt;/p&gt;</description></item>
</channel></rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Log</title><author><name>Bo</name></author>
<entry><title>First</title><link rel="alternate" href="https://example.org/first"/><published>2025-01-02T03:04:05Z</published>
<category term="news"/><content type="html">&lt;p&gt;One &lt;em&gt;line&lt;/em&gt;.&lt;/p&gt;</content></entry>
<entry><title type="text">Second</title><updated>2025-02-03T00:00:00Z</updated><author><name>Cy</name></author>
<content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><ul><li>a</li><li>b</li></ul></div></content></entry>
</feed>`;

test('a two-item RSS feed imports into two docs with titles, dates, authors, tags, sources and HTML blocks, fetching nothing', async () => {
  const out = path.join(tmp, 'rss-out');
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = async () => (fetched++, Promise.reject(new Error('no fetch')));
  const r = await call(['import', put('blog.rss', RSS), '-o', out]).finally(() => (globalThis.fetch = real));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fetched, 0, 'no link or image is fetched');
  const got = docs(out);
  assert.deepEqual(Object.keys(got), ['low-tide-kelp-2.json', 'low-tide-kelp.json']);
  const first = got['low-tide-kelp.json'];
  assert.equal(first.title, 'Low tide & kelp');
  assert.deepEqual(first.meta, { author: 'Ada', tags: ['sea', 'Kelp'], date: '2025-06-10T04:00:00Z', source: 'https://example.org/low-tide' });
  assert.deepEqual(first.blocks.map((b) => b.type), ['heading', 'paragraph', 'image']);
  assert.equal(first.blocks[2].src, 'https://example.org/kelp.png', 'the image keeps its address as written');
  const second = got['low-tide-kelp-2.json'];
  assert.deepEqual(second.meta, { date: '2025-06-11T06:30:00Z' });
  assert.equal(second.blocks[0].type, 'paragraph');
  assert.match(JSON.stringify(second.blocks), /https:\/\/example\.org\/more/);
});

test('a two-entry Atom feed imports into two docs, the feed author standing in where an entry has none', async () => {
  const out = path.join(tmp, 'atom-out');
  const r = await call(['import', put('log.atom', ATOM), '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).files.length, 2);
  const got = docs(out);
  assert.deepEqual(got['first.json'].meta, { author: 'Bo', tags: ['news'], date: '2025-01-02T03:04:05Z', source: 'https://example.org/first' });
  assert.equal(got['first.json'].blocks[0].type, 'paragraph');
  assert.deepEqual(got['second.json'].meta, { author: 'Cy', date: '2025-02-03T00:00:00Z' });
  assert.equal(got['second.json'].blocks[0].type, 'list');
});

test('a feed written by portable-doc feed imports back to docs with the same titles and dates', async () => {
  const blog = path.join(tmp, 'blog');
  put('blog/a.json', JSON.stringify({ title: 'Tom & Jerry', meta: { date: '2026-11-01' }, blocks: [{ type: 'paragraph', text: 'Fish & chips.' }] }));
  put('blog/b.json', JSON.stringify({ title: 'Second', meta: { date: '2026-12-01T09:30:00Z' }, blocks: [{ type: 'paragraph', text: 'More.' }] }));
  const feed = path.join(tmp, 'round.xml');
  assert.equal((await call(['feed', blog, '--base-url', 'https://example.org/', '-o', feed])).status, 0);
  assert.equal(isFeed(feed), true, 'a .xml whose root is <feed> is a feed');
  const out = path.join(tmp, 'round-out');
  const r = await call(['import', feed, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const back = Object.values(docs(out)).map((d) => [d.title, d.meta.date]).sort();
  assert.deepEqual(back, [['Second', '2026-12-01T09:30:00Z'], ['Tom & Jerry', '2026-11-01T00:00:00Z']]);
});

test('a feed with no entries or another root is refused, and a Confluence .xml is no feed', async () => {
  const empty = await call(['import', put('empty.rss', '<rss><channel><title>x</title></channel></rss>'), '-o', path.join(tmp, 'e')]);
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /no <item> in the feed/);
  const other = await call(['import', put('page.atom', '<html><body/></html>'), '-o', path.join(tmp, 'o')]);
  assert.equal(other.status, 2);
  assert.match(other.stderr, /not an RSS or Atom feed: its root is <html>/);
  assert.equal(isFeed(put('page.xml', '<p>Hi <ac:emoticon ac:name="smile"/></p>')), false);
});

test('hostile feeds are cut by the work meter in under a second each', () => {
  const head = '<rss><channel><item><title>Kept</title><description>ok</description></item><item><title>Bomb</title><description>';
  const cases = {
    // [the feed, the entries that closed before the cut]
    nested: [head + '<a>'.repeat(100_000) + '</description></item></channel></rss>', 1],
    line: [head + 'x'.repeat(20_000_000) + '</description></item></channel></rss>', 1],
    repeats: [head + '</description></item>' + '<i/>'.repeat(2_000_000) + '</channel></rss>', 2],
  };
  for (const [name, [text, kept]] of Object.entries(cases)) {
    const file = put(`${name}.rss`, text);
    const got = underBudget(1000, () => importFeed(file, path.join(tmp, `hostile-${name}`)));
    assert.equal(got.docs?.length, kept, `${name}: ${JSON.stringify(got.error)}`);
    assert.equal(got.notices[0].code, 'import_work_spent', name);
  }
  const many = importFeed(put('many.rss', `<rss><channel>${'<item><title>t</title></item>'.repeat(5)}</channel></rss>`), path.join(tmp, 'many'), { max: 3 });
  assert.equal(many.docs.length, 3);
  assert.equal(many.notices[0].code, 'feed_entries_left_out');
});
