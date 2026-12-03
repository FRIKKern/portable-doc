import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MAX_ENTRIES, isFeed, readFeed } from './feed-import.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feed-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// A fetch that counts: the import reads the feed file and nothing else.
const realFetch = globalThis.fetch;
let fetched = 0;
globalThis.fetch = async () => {
  fetched++;
  throw new Error('the feed import fetched an address');
};
after(() => {
  globalThis.fetch = realFetch;
});

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}
const put = (name, text) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, text);
  return file;
};
const docsIn = (folder) => Object.fromEntries(fs.readdirSync(folder).sort().map((f) => [f, JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8'))]));
const types = (doc) => doc.blocks.map((b) => b.type);

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel><title>Fox blog</title><link>https://blog.example/</link>
<item>
  <title>Hello &amp; welcome</title><link>https://blog.example/hello</link>
  <dc:creator><![CDATA[Ada]]></dc:creator><pubDate>Mon, 02 Nov 2026 09:30:00 +0100</pubDate>
  <category><![CDATA[News]]></category><category>Foxes</category>
  <description>Short.</description>
  <content:encoded><![CDATA[<h2>Start</h2><p>The <strong>quick</strong> fox.</p><p><img src="/img/fox.png" alt="A fox"></p>]]></content:encoded>
</item>
<item>
  <title>Hello &amp; welcome</title><link>https://blog.example/hello-again</link><pubDate>Tue, 03 Nov 2026 00:00:00 GMT</pubDate>
  <author>bo@blog.example (Bo)</author><category>News</category>
  <description>&lt;p&gt;Second &lt;em&gt;post&lt;/em&gt;.&lt;/p&gt;</description>
</item>
</channel></rss>
`;

test('a two-item RSS imports into two docs with titles, dates, authors, tags and their HTML as blocks, fetching nothing', async () => {
  const out = path.join(tmp, 'rss-out');
  const r = await call(['import', put('blog.rss', RSS), '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const docs = docsIn(out);
  assert.deepEqual(Object.keys(docs), ['hello-welcome-2.json', 'hello-welcome.json']);
  const [first, second] = [docs['hello-welcome.json'], docs['hello-welcome-2.json']];
  assert.equal(first.title, 'Hello & welcome');
  assert.deepEqual(first.meta, { date: '2026-11-02T08:30:00Z', author: 'Ada', tags: ['News', 'Foxes'], source: 'https://blog.example/hello' });
  assert.deepEqual(types(first), ['heading', 'paragraph', 'image']);
  assert.equal(first.blocks[2].src, '/img/fox.png', 'an image keeps its address as written');
  assert.deepEqual(second.meta, { date: '2026-11-03', author: 'Bo', tags: ['News'], source: 'https://blog.example/hello-again' });
  assert.deepEqual(types(second), ['paragraph']);
  for (const doc of [first, second]) assert.equal(validate(doc).ok, true);
  assert.equal(fetched, 0, 'nothing is fetched');
});

test('a two-entry Atom feed imports into two docs; the feed author stands in for an entry without one', () => {
  const atom = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Notes</title><author><name>Feed Author</name></author>
  <entry><title type="html">First &lt;em&gt;note&lt;/em&gt;</title><link rel="alternate" href="https://notes.example/first"/>
    <updated>2026-10-05T00:00:00Z</updated><published>2026-10-01T12:00:00+02:00</published>
    <author><name>Bo</name></author><category term="ideas"/><category term="ideas"/>
    <content type="html">&lt;p&gt;One &lt;a href="https://x.example/"&gt;link&lt;/a&gt;.&lt;/p&gt;</content></entry>
  <entry><title>Second</title><updated>2026-10-06T08:00:00Z</updated>
    <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><ul><li>a</li><li>b</li></ul></div></content></entry>
</feed>`;
  const { entries, notices } = readFeed(atom);
  assert.deepEqual(notices, []);
  assert.deepEqual(entries.map((e) => e.name), ['first-note', 'second']);
  assert.equal(entries[0].doc.title, 'First note');
  assert.deepEqual(entries[0].doc.meta, { date: '2026-10-01T10:00:00Z', author: 'Bo', tags: ['ideas'], source: 'https://notes.example/first' });
  assert.deepEqual(types(entries[0].doc), ['paragraph']);
  assert.deepEqual(entries[1].doc.meta, { date: '2026-10-06T08:00:00Z', author: 'Feed Author' });
  assert.deepEqual(types(entries[1].doc), ['list']);
});

test('a feed written by portable-doc feed imports back to docs with the same titles and dates', async () => {
  const blog = path.join(tmp, 'round');
  fs.mkdirSync(blog);
  fs.writeFileSync(path.join(blog, 'a.json'), JSON.stringify({ title: 'Tom & Jerry <3', meta: { date: '2026-11-01' }, blocks: [{ type: 'paragraph', text: 'Fish here.' }] }));
  fs.writeFileSync(path.join(blog, 'b.json'), JSON.stringify({ title: 'Second post', meta: { date: '2026-12-01T09:30:00Z' }, blocks: [{ type: 'paragraph', text: 'More.' }] }));
  const written = await call(['feed', blog, '--base-url', 'https://example.org/blog', '-o', path.join(tmp, 'round.xml')]);
  assert.equal(written.status, 0, written.stderr);
  assert.equal(isFeed(path.join(tmp, 'round.xml')), true, 'a .xml whose root is <feed> is a feed');
  const out = path.join(tmp, 'round-out');
  const r = await call(['import', path.join(tmp, 'round.xml'), '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const back = Object.values(docsIn(out)).map((d) => [d.title, d.meta.date]).sort();
  assert.deepEqual(back, [['Second post', '2026-12-01T09:30:00Z'], ['Tom & Jerry <3', '2026-11-01']]);
});

test('no entries or another root is refused; a Confluence .xml is not a feed', async () => {
  const none = await call(['import', put('empty.rss', '<rss><channel><title>x</title></channel></rss>'), '-o', path.join(tmp, 'none')]);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /no <item> in the feed/);
  const other = await call(['import', put('page.atom', '<html><body>hi</body></html>'), '-o', path.join(tmp, 'other')]);
  assert.equal(other.status, 2);
  assert.match(other.stderr, /not an RSS or Atom feed: its root element is <html>/);
  assert.equal(isFeed(put('page.xml', '<p>Hi <ac:link><ri:page ri:content-title="Home"/></ac:link></p>')), false);
});

test('hostile feeds are cut by the work meter under a second; past MAX_ENTRIES the rest is left out', () => {
  const head = '<rss><channel><item><title>kept</title><description>d</description></item><item><title>deep</title>';
  const cases = {
    nested: `${head}${'<a>'.repeat(100_000)}x${'</a>'.repeat(100_000)}</item></channel></rss>`,
    line: `${head}<description>${'word '.repeat(400_000)}</description></item></channel></rss>`,
    repeats: `${head}${'<x/>'.repeat(300_000)}</item></channel></rss>`,
  };
  for (const [name, text] of Object.entries(cases)) {
    const got = underBudget(1000, () => readFeed(text, { budget: 2_000_000 }));
    assert.ok(got.notices.some((n) => n.code === 'import_work_spent' && n.rule === 'budget'), `${name}: cut by the meter`);
    assert.equal(got.entries[0].doc.title, 'kept', `${name}: the entry before the cut is kept`);
  }
  // 100,000 nested elements pass the budget the file's own size gives, long before their end.
  assert.ok(underBudget(1000, () => readFeed(cases.nested)).notices.some((n) => n.code === 'import_work_spent'));
  assert.equal(MAX_ENTRIES, 10_000);
  const many = underBudget(1000, () => readFeed(`<rss><channel>${'<item><title>same</title></item>'.repeat(MAX_ENTRIES + 5)}</channel></rss>`));
  assert.equal(many.entries.length, MAX_ENTRIES);
  assert.equal(many.entries.at(-1).name, `same-${MAX_ENTRIES}`);
  assert.ok(many.notices.some((n) => n.code === 'feed_entries_capped'));
});
