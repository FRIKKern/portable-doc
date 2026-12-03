// SPDX-License-Identifier: Apache-2.0
// import blog.rss -o folder: one doc per <item> or <entry>, with its title, date, author, tags, link and
// HTML as blocks; nothing fetched; a feed portable-doc feed wrote imports back; a hostile feed is cut
// by the work meter in time.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { isFeed, readFeed } from './feed-import.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feed-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// No address is ever fetched: any call fails the test.
let fetched = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async () => (fetched++, Promise.reject(new Error('fetch called')));
after(() => void (globalThis.fetch = realFetch));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}
const put = (name, text) => (fs.writeFileSync(path.join(tmp, name), text), path.join(tmp, name));
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const types = (doc) => doc.blocks.map((b) => b.type);

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
  <title>A blog</title>
  <link>https://blog.example.org/</link>
  <item>
    <title>Hello &amp; welcome</title>
    <link>https://blog.example.org/2026/hello-world/</link>
    <dc:creator><![CDATA[Ada Writer]]></dc:creator>
    <pubDate>Tue, 01 Dec 2026 09:30:00 GMT</pubDate>
    <category><![CDATA[News]]></category>
    <category>Intro</category>
    <description>Short summary.</description>
    <content:encoded><![CDATA[<h2>First</h2><p>Some <strong>bold</strong> words.</p><p><img src="https://cdn.example.org/a.png" alt="A cat"></p><ul><li>one</li><li>two</li></ul>]]></content:encoded>
  </item>
  <item>
    <title>Second post</title>
    <link>https://blog.example.org/?p=12</link>
    <author>bo@example.org (Bo Writer)</author>
    <pubDate>Wed, 02 Dec 2026 10:00:00 +0100</pubDate>
    <category>News</category>
    <description>&lt;p&gt;Escaped &lt;em&gt;HTML&lt;/em&gt; body.&lt;/p&gt;&lt;p&gt;&lt;img src="/pics/b.jpg" alt="B"&gt;&lt;/p&gt;</description>
  </item>
</channel>
</rss>
`;

test('a two-item RSS feed imports to two docs with title, date, author, tags, source and its HTML as blocks', async () => {
  const file = put('blog.rss', RSS);
  const out = path.join(tmp, 'rss-out');
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['hello-world.json', 'second-post.json']);
  const a = read(path.join(out, 'hello-world.json'));
  assert.equal(a.title, 'Hello & welcome');
  assert.deepEqual(a.meta, { date: '2026-12-01T09:30:00Z', author: 'Ada Writer', tags: ['News', 'Intro'], source: 'https://blog.example.org/2026/hello-world/' });
  assert.deepEqual(types(a), ['heading', 'paragraph', 'image', 'list']);
  assert.equal(a.blocks[2].src, 'https://cdn.example.org/a.png', 'the image keeps its address as written');
  const b = read(path.join(out, 'second-post.json'));
  assert.equal(b.title, 'Second post');
  assert.deepEqual(b.meta, { date: '2026-12-02T09:00:00Z', author: 'Bo Writer', tags: ['News'], source: 'https://blog.example.org/?p=12' });
  assert.deepEqual(types(b), ['paragraph', 'image']);
  assert.equal(b.blocks[1].src, '/pics/b.jpg', 'kept as written, not made full against the link');
  for (const name of ['hello-world.json', 'second-post.json']) assert.equal((await call(['validate', path.join(out, name)])).status, 0, `${name} is valid`);
  assert.equal(fetched, 0);
});

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Notes</title>
  <author><name>Feed Owner</name></author>
  <entry>
    <title type="html">Tea &amp;amp; &lt;b&gt;cake&lt;/b&gt;</title>
    <link rel="alternate" href="https://notes.example.org/tea.html"/>
    <published>2026-11-30T08:00:00Z</published>
    <updated>2026-12-01T08:00:00Z</updated>
    <author><name>Cy Writer</name></author>
    <category term="food"/>
    <content type="html">&lt;p&gt;Hot &lt;a href="https://example.org/"&gt;tea&lt;/a&gt;.&lt;/p&gt;</content>
  </entry>
  <entry>
    <title>Tea</title>
    <link href="https://notes.example.org/other/tea"/>
    <updated>2026-11-29T08:00:00Z</updated>
    <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><h2>Green</h2><p>Leaves.</p></div></content>
  </entry>
</feed>
`;

test('a two-entry Atom feed imports to two docs, clash-safe names, the feed author for an entry without one', async () => {
  const file = put('notes.atom', ATOM);
  const out = path.join(tmp, 'atom-out');
  const r = await call(['import', file, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).files.map((f) => path.basename(f.output)), ['tea.json', 'tea-2.json']);
  const a = read(path.join(out, 'tea.json'));
  assert.equal(a.title, 'Tea & cake');
  assert.deepEqual(a.meta, { date: '2026-11-30T08:00:00Z', updated: '2026-12-01T08:00:00Z', author: 'Cy Writer', tags: ['food'], source: 'https://notes.example.org/tea.html' });
  assert.deepEqual(types(a), ['paragraph']);
  const b = read(path.join(out, 'tea-2.json'));
  assert.deepEqual(b.meta, { date: '2026-11-29T08:00:00Z', author: 'Feed Owner', source: 'https://notes.example.org/other/tea' });
  assert.deepEqual(types(b), ['heading', 'paragraph']);
  assert.equal(fetched, 0);
});

test('a feed portable-doc feed wrote imports back to docs with the same titles and dates', async () => {
  const blog = path.join(tmp, 'round');
  fs.mkdirSync(blog);
  fs.writeFileSync(path.join(blog, 'a.json'), JSON.stringify({ title: 'Tom & Jerry <3', meta: { date: '2026-11-01' }, blocks: [{ type: 'paragraph', text: 'Fish&chips <tag> here.' }] }));
  fs.writeFileSync(path.join(blog, 'b.json'), JSON.stringify({ title: 'Second "post"', meta: { date: '2026-12-01T09:30:00+01:00' }, blocks: [{ type: 'paragraph', text: 'More words.' }] }));
  const feed = path.join(tmp, 'round.atom');
  const w = await call(['feed', blog, '--base-url', 'https://example.org/blog', '--title', 'Round', '-o', feed]);
  assert.equal(w.status, 0, w.stderr);
  const out = path.join(tmp, 'round-out');
  const r = await call(['import', feed, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const back = Object.fromEntries(fs.readdirSync(out).map((name) => [name, read(path.join(out, name))]));
  assert.deepEqual(Object.keys(back).sort(), ['a.json', 'b.json']);
  for (const name of ['a.json', 'b.json']) {
    const doc = JSON.parse(fs.readFileSync(path.join(blog, name), 'utf8'));
    assert.equal(back[name].title, doc.title);
    assert.equal(Date.parse(back[name].meta.date), Date.parse(doc.meta.date.length === 10 ? `${doc.meta.date}T00:00:00Z` : doc.meta.date));
  }
  assert.ok(JSON.stringify(back['a.json'].blocks).includes('Fish&chips <tag> here.'), 'an Atom text summary keeps its words as text');
  assert.equal(fetched, 0);
});

test('a .xml file goes by its root: <rss> is a feed, Confluence is not; no entries or another root is refused', async () => {
  assert.equal(isFeed(put('feed.xml', `<?xml version="1.0"?>\n<!-- a comment -->\n${RSS.slice(RSS.indexOf('<rss'))}`)), true);
  assert.equal(isFeed(put('page.xml', '<p>Hi <ac:structured-macro ac:name="info"><ac:rich-text-body><p>Note</p></ac:rich-text-body></ac:structured-macro></p>')), false);
  const page = await call(['import', path.join(tmp, 'page.xml')]);
  assert.equal(page.status, 0, page.stderr);
  assert.ok(JSON.parse(page.stdout).blocks.length > 0, 'Confluence still reads as one doc on stdout');
  const empty = await call(['import', put('empty.rss', '<rss><channel><title>Nothing</title></channel></rss>'), '-o', path.join(tmp, 'empty-out')]);
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /no <item> or <entry> in the feed: nothing to import/);
  const html = await call(['import', put('page.rss', '<html><body><p>Hi</p></body></html>'), '-o', path.join(tmp, 'html-out')]);
  assert.equal(html.status, 2);
  assert.match(html.stderr, /not an RSS or Atom feed: its root element is <html>, not <rss> or <feed>/);
  assert.equal(fs.existsSync(path.join(tmp, 'html-out')), false, 'nothing written');
});

test('a hostile feed is cut by the work meter in time: deep nesting, a huge line, many repeats', () => {
  const nested = `<rss><channel><item><title>Kept</title></item><item><title>Deep</title><description>${'<x>'.repeat(100_000)}</description></item></channel></rss>`;
  const deep = underBudget(1000, () => readFeed(nested));
  assert.equal(deep.notices[0].code, 'import_work_spent');
  assert.deepEqual(deep.entries.map((e) => e.doc.title), ['Kept', 'Deep']);
  const line = `<rss><channel><item><title>Long</title><description>${'word '.repeat(400_000)}</description></item></channel></rss>`;
  const long = underBudget(1000, () => readFeed(line, { limits: { budget: 1_000_000 } }));
  assert.equal(long.entries.length, 1);
  const many = `<rss><channel>${'<item><title>Same</title></item>'.repeat(10_050)}</channel></rss>`;
  const repeats = underBudget(1000, () => readFeed(many));
  assert.equal(repeats.entries.length, 10_000);
  assert.deepEqual(repeats.notices.map((n) => [n.code, n.count]), [['feed_entries_left_out', 50]]);
  assert.equal(repeats.entries.at(-1).name, 'same-10000', 'clash names stay one step each');
});
