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
const docsIn = (folder) => Object.fromEntries(fs.readdirSync(folder).sort().map((f) => [f, JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8'))]));

// Every import here runs with fetch stubbed: a feed's links and images are kept, never fetched.
let fetched = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async () => {
  fetched++;
  throw new Error('fetched');
};
after(() => {
  globalThis.fetch = realFetch;
  assert.equal(fetched, 0, 'an import fetched an address');
});

const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel><title>A blog</title><link>https://example.org/</link>
<item><title>Fish &amp; chips</title><link>https://example.org/fish</link><dc:creator>Ada Writer</dc:creator>
<pubDate>Mon, 02 Feb 2026 10:30:00 +0000</pubDate><category>food</category><category><![CDATA[travel]]></category>
<description>Short version.</description>
<content:encoded><![CDATA[<h2>Batter</h2><p>Crisp <strong>and</strong> hot.</p><p><img src="https://example.org/fish.png" alt="Fish"></p>]]></content:encoded></item>
<item><title>Fish &amp; chips</title><guid>https://example.org/again</guid><author>ben@example.org (Ben Second)</author>
<pubDate>Tue, 03 Feb 2026 08:00:00 GMT</pubDate><description>&lt;p&gt;Escaped &lt;em&gt;HTML&lt;/em&gt; body.&lt;/p&gt;</description></item>
</channel></rss>
`;

test('a two-item RSS feed imports into two docs with titles, dates, authors, tags, sources and its HTML as blocks', async () => {
  const file = put('blog.rss', rss);
  const out = path.join(tmp, 'rss-out');
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const docs = docsIn(out);
  assert.deepEqual(Object.keys(docs), ['fish-chips-2.json', 'fish-chips.json']);
  const one = docs['fish-chips.json'];
  assert.equal(one.title, 'Fish & chips');
  assert.deepEqual(one.meta, { date: '2026-02-02T10:30:00Z', author: 'Ada Writer', tags: ['food', 'travel'], source: 'https://example.org/fish' });
  assert.deepEqual(one.blocks.map((b) => b.type), ['heading', 'paragraph', 'image']);
  assert.match(JSON.stringify(one.blocks), /https:\/\/example\.org\/fish\.png/);
  const two = docs['fish-chips-2.json'];
  assert.deepEqual(two.meta, { date: '2026-02-03T08:00:00Z', author: 'Ben Second', source: 'https://example.org/again' });
  assert.deepEqual(two.blocks.map((b) => b.type), ['paragraph']);
  assert.match(JSON.stringify(two.blocks), /Escaped/);
});

test('a two-entry Atom feed imports into two docs, its xhtml, html and text content as blocks', async () => {
  const atom = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Notes</title><id>urn:notes</id><author><name>Feed Owner</name></author>
<entry><title type="html">First &lt;em&gt;post&lt;/em&gt;</title><id>urn:1</id><link rel="alternate" href="https://example.org/first"/>
<published>2026-11-01T09:00:00+01:00</published><updated>2026-11-02T00:00:00Z</updated><author><name>Cy Author</name></author>
<category term="news"/><content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Plain <a href="./second.html">link</a>.</p></div></content></entry>
<entry><title>Second</title><id>urn:2</id><updated>2026-11-05T12:00:00Z</updated><summary>One line.

Another paragraph.</summary></entry>
</feed>
`;
  const file = put('notes.atom', atom);
  const got = importFeed(file, path.join(tmp, 'atom-out'));
  assert.equal(got.error, undefined, got.error?.message);
  const docs = docsIn(path.join(tmp, 'atom-out'));
  assert.deepEqual(Object.keys(docs), ['first-post.json', 'second.json']);
  assert.equal(docs['first-post.json'].title, 'First post');
  assert.deepEqual(docs['first-post.json'].meta, { date: '2026-11-01T08:00:00Z', author: 'Cy Author', tags: ['news'], source: 'https://example.org/first' });
  assert.match(JSON.stringify(docs['first-post.json'].blocks), /\.\/second\.html/);
  assert.deepEqual(docs['second.json'].meta, { date: '2026-11-05T12:00:00Z', author: 'Feed Owner' });
  assert.deepEqual(docs['second.json'].blocks.map((b) => b.type), ['paragraph', 'paragraph']);
});

test('a feed portable-doc feed wrote imports back to docs with the same titles and dates', async () => {
  const blog = path.join(tmp, 'round', 'blog');
  fs.mkdirSync(blog, { recursive: true });
  fs.writeFileSync(path.join(blog, 'a.json'), JSON.stringify({ title: 'Tom & Jerry <3', meta: { date: '2026-11-01' }, blocks: [{ type: 'paragraph', text: 'Cat and mouse.' }] }));
  fs.writeFileSync(path.join(blog, 'b.json'), JSON.stringify({ title: 'Later', meta: { date: '2026-12-01T09:30:00Z' }, blocks: [{ type: 'paragraph', text: 'More words.' }] }));
  const written = path.join(tmp, 'round', 'feed.xml');
  const w = await call(['feed', blog, '--base-url', 'https://example.org/blog', '--author', 'Dee', '-o', written]);
  assert.equal(w.status, 0, w.stderr);
  assert.ok(isFeed(written), 'a .xml whose root is <feed> reads as a feed');
  const out = path.join(tmp, 'round', 'back');
  const r = await call(['import', written, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).files.length, 2);
  const docs = Object.values(docsIn(out)).sort((a, b) => a.meta.date.localeCompare(b.meta.date));
  assert.deepEqual(docs.map((d) => [d.title, d.meta.date, d.meta.author, d.meta.source]), [
    ['Tom & Jerry <3', '2026-11-01T00:00:00Z', 'Dee', 'https://example.org/blog/a.html'],
    ['Later', '2026-12-01T09:30:00Z', 'Dee', 'https://example.org/blog/b.html'],
  ]);
});

test('a feed with no entries, or a root that is neither <rss> nor <feed>, is refused; a Confluence .xml is no feed', async () => {
  const empty = await call(['import', put('empty.rss', '<rss version="2.0"><channel><title>None</title></channel></rss>'), '-o', path.join(tmp, 'empty-out')]);
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /the feed has no <item> or <entry>/);
  const page = await call(['import', put('page.atom', '<html><body><p>Hi</p></body></html>'), '-o', path.join(tmp, 'page-out')]);
  assert.equal(page.status, 2);
  assert.match(page.stderr, /neither <rss> nor <feed>/);
  const broken = importFeed(put('broken.rss', '<rss><channel><item><title>x</item></channel></rss>'), path.join(tmp, 'broken-out'));
  assert.match(broken.error.message, /not well-formed XML, line 1: <\/item> closes <title>/);
  assert.equal(isFeed(put('page.xml', '<ac:structured-macro ac:name="info"><ac:rich-text-body><p>Hi</p></ac:rich-text-body></ac:structured-macro>')), false);
  assert.equal(isFeed(put('feed.xml', '<?xml version="1.0"?>\n<!-- a blog -->\n<rss version="2.0"><channel/></rss>')), true);
});

test('past the entry limit the rest are left out with one notice', () => {
  const items = Array.from({ length: 5 }, (_, n) => `<item><title>Post ${n}</title></item>`).join('');
  const got = importFeed(put('many.rss', `<rss><channel>${items}</channel></rss>`), path.join(tmp, 'many-out'), { max: 3 });
  assert.equal(got.docs.length, 3);
  assert.deepEqual(got.notices.map((n) => n.code), ['feed_entries_left_out']);
});

test('hostile feeds are cut by the work meter or read whole, each under 1 s', () => {
  // 100,000 nested elements in the second entry: the meter stops the read, the first entry is kept.
  const nested = `<rss><channel><item><title>Kept</title></item><item><title>Deep</title><description>${'<a>'.repeat(100_000)}</description></item></channel></rss>`;
  const deep = underBudget(1000, () => importFeed(put('deep.rss', nested), path.join(tmp, 'deep-out'), { limits: { budget: 200_000 } }));
  assert.deepEqual(deep.docs.map((d) => path.basename(d.output)), ['kept.json']);
  assert.deepEqual(deep.notices.map((n) => [n.code, n.rule]), [['import_work_spent', 'budget']]);
  // The same nesting under the default budget is read to its end and refused as not well-formed, with no stack overflow.
  const unclosed = underBudget(1000, () => importFeed(put('unclosed.rss', nested), path.join(tmp, 'unclosed-out')));
  assert.match(unclosed.error.message, /<\/description> closes <a>/);
  // A 2 MB title on one line and 50,000 repeated categories.
  const huge = `<rss><channel><item><title>${'w'.repeat(2_000_000)}</title>${'<category>x</category>'.repeat(50_000)}<description>Body.</description></item></channel></rss>`;
  const wide = underBudget(1000, () => importFeed(put('wide.rss', huge), path.join(tmp, 'wide-out')));
  assert.equal(wide.docs.length, 1);
  const doc = JSON.parse(fs.readFileSync(path.join(tmp, 'wide-out', path.basename(wide.docs[0].output)), 'utf8'));
  assert.deepEqual(doc.meta.tags, ['x']);
  assert.equal(path.basename(wide.docs[0].output), `${'w'.repeat(80)}.json`);
});
