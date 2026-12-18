import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { meterFor } from '@portable-doc/text';
import { importFeed, isFeed, parseFeed, readFeed } from './feed-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feed-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const kinds = (doc) => doc.blocks.map((b) => b.type);

const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel><title>Field notes</title><link>https://blog.example/</link>
<item>
  <title>Tides &amp; moons</title>
  <link>https://blog.example/tides</link>
  <pubDate>Mon, 15 Jan 2024 09:30:00 +0000</pubDate>
  <dc:creator>Ada</dc:creator>
  <category>sea</category><category><![CDATA[moon]]></category>
  <description>A short summary.</description>
  <content:encoded><![CDATA[<h2>High water</h2><p>The <strong>moon</strong> pulls.</p><img src="/media/tide.png" alt="A tide">]]></content:encoded>
</item>
<item>
  <title>Tides &amp; moons</title>
  <guid isPermaLink="true">https://blog.example/tides-again</guid>
  <pubDate>Tue, 16 Jan 2024 10:00:00 GMT</pubDate>
  <author>ada@blog.example (Ada L)</author>
  <description>&lt;p&gt;Second &lt;em&gt;post&lt;/em&gt;.&lt;/p&gt;</description>
</item>
</channel></rss>
`;

const atom = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Changelog</title>
  <author><name>The team</name></author>
  <entry>
    <title>Release one</title>
    <link rel="alternate" href="https://example.org/one.html"/>
    <published>2024-02-01T08:00:00Z</published>
    <updated>2024-02-02T08:00:00Z</updated>
    <author><name>Bo</name></author>
    <category term="release"/>
    <content type="html">&lt;p&gt;First &lt;a href="https://example.org/x"&gt;link&lt;/a&gt;.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;one&lt;/li&gt;&lt;/ul&gt;</content>
  </entry>
  <entry>
    <title type="html">Release &lt;b&gt;two&lt;/b&gt;</title>
    <link href="https://example.org/two.html"/>
    <updated>2024-03-01T08:00:00Z</updated>
    <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Second <em>entry</em>.</p></div></content>
  </entry>
</feed>
`;

test('a two-item RSS with content:encoded and categories imports into two docs with title, date, author, tags, source and blocks', () => {
  const file = path.join(tmp, 'blog.rss');
  fs.writeFileSync(file, rss);
  const out = path.join(tmp, 'rss-out');
  const r = run(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['tides-moons-2.json', 'tides-moons.json']);
  const one = json(path.join(out, 'tides-moons.json'));
  assert.equal(one.title, 'Tides & moons');
  assert.deepEqual(one.meta, { author: 'Ada', date: '2024-01-15T09:30:00Z', tags: ['sea', 'moon'], source: 'https://blog.example/tides' });
  assert.deepEqual(kinds(one), ['heading', 'paragraph', 'image']);
  assert.equal(one.blocks[2].src, '/media/tide.png', 'the image keeps its address as written');
  const two = json(path.join(out, 'tides-moons-2.json'));
  assert.deepEqual(two.meta, { author: 'Ada L', date: '2024-01-16T10:00:00Z', source: 'https://blog.example/tides-again' });
  assert.deepEqual(kinds(two), ['paragraph']);
  assert.match(JSON.stringify(two.blocks), /Second/);
  for (const name of fs.readdirSync(out)) assert.equal(run(['validate', path.join(out, name)]).status, 0, name);
});

test('a two-entry Atom feed imports into two docs, the feed author for an entry with none', () => {
  const file = path.join(tmp, 'changes.xml');
  fs.writeFileSync(file, atom);
  assert.equal(isFeed(file), true);
  const got = importFeed(file, path.join(tmp, 'atom-out'));
  assert.equal(got.error, undefined);
  const [one, two] = got.docs.map((d) => json(d.output));
  assert.deepEqual([one.title, two.title], ['Release one', 'Release two']);
  assert.deepEqual(one.meta, { author: 'Bo', date: '2024-02-01T08:00:00Z', tags: ['release'], source: 'https://example.org/one.html' });
  assert.deepEqual(two.meta, { author: 'The team', date: '2024-03-01T08:00:00Z', source: 'https://example.org/two.html' });
  assert.deepEqual(kinds(one), ['paragraph', 'list']);
  assert.deepEqual(kinds(two), ['paragraph']);
});

test('a feed written by portable-doc feed imports back to docs with the same titles and dates', () => {
  const blog = path.join(tmp, 'blog');
  fs.mkdirSync(blog);
  fs.writeFileSync(path.join(blog, 'a.json'), JSON.stringify({ title: 'Spring', meta: { date: '2026-03-01' }, blocks: [{ type: 'paragraph', text: 'Buds open.' }] }));
  fs.writeFileSync(path.join(blog, 'b.json'), JSON.stringify({ title: 'Autumn', meta: { date: '2026-09-01T08:30:00Z' }, blocks: [{ type: 'paragraph', text: 'Leaves fall.' }] }));
  const written = path.join(tmp, 'round.atom');
  const w = run(['feed', blog, '--base-url', 'https://example.org/', '-o', written]);
  assert.equal(w.status, 0, w.stderr);
  const got = importFeed(written, path.join(tmp, 'round-out'));
  assert.equal(got.error, undefined);
  const back = got.docs.map((d) => json(d.output)).map((d) => [d.title, Date.parse(d.meta.date)]);
  assert.deepEqual(back.sort(), [['Autumn', Date.parse('2026-09-01T08:30:00Z')], ['Spring', Date.parse('2026-03-01')]]);
});

test('nothing is fetched: a stubbed fetch is never called, and addresses stay text', () => {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = (...args) => {
    calls.push(args);
    throw new Error('fetched');
  };
  try {
    const got = readFeed(rss.replace('<description>A short', '<enclosure url="https://blog.example/a.mp3"/><description>A short'));
    assert.equal(got.docs.length, 2);
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(calls, []);
});

test('a root that is not <rss> or <feed>, or a feed with no entries, is refused with a plain message', () => {
  assert.match(readFeed('<html><body/></html>').error.message, /not an RSS or Atom feed: its root element is <html>/);
  assert.match(readFeed('<rss><channel><title>Empty</title></channel></rss>').error.message, /the feed has no <item>: nothing to import/);
  assert.match(readFeed('<feed xmlns="http://www.w3.org/2005/Atom"><title>Empty</title></feed>').error.message, /the feed has no <entry>/);
  const file = path.join(tmp, 'page.rss');
  fs.writeFileSync(file, '<opml><body/></opml>');
  const r = run(['import', file, '-o', path.join(tmp, 'never')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /page\.rss: not an RSS or Atom feed/);
  assert.equal(fs.existsSync(path.join(tmp, 'never')), false);
});

test('hostile feeds are cut by the work meter under 1 s: 100,000 nested elements, a huge line, many repeats', () => {
  const deep = `<rss><channel><item><title>Deep</title>${'<b>'.repeat(100_000)}x${'</b>'.repeat(100_000)}</item></channel></rss>`;
  const cut = underBudget(1000, () => readFeed(deep));
  assert.equal(cut.docs[0].doc.title, 'Deep');
  assert.ok(cut.notices.some((n) => n.code === 'import_work_spent'), 'the meter cut the nesting');

  const huge = `<rss><channel><item><title>Huge</title><description>${'word '.repeat(4_000_000)}</description></item></channel></rss>`;
  const long = underBudget(1000, () => readFeed(huge));
  assert.ok(long.notices.some((n) => n.code === 'import_work_spent'));

  const many = `<rss><channel>${'<item><title>t</title></item>'.repeat(20_000)}</channel></rss>`;
  const repeats = underBudget(1000, () => readFeed(many));
  assert.equal(repeats.docs.length, 10_000);
  assert.ok(repeats.notices.some((n) => n.code === 'feed_entries_left_out' && n.count === 10_000));
});

test('a tag with a 100,000-character run of name letters, or an unclosed value full of them, reads its attributes in one walk', () => {
  // Before, the attribute regex tried again from each letter of the run: about 8 s for each of these.
  const run = 'a_'.repeat(50_000);
  const feed = `<rss><channel><item><title>Long tag</title><link ${run} rel='alternate' href="https://blog.example/long"/></item></channel></rss>`;
  const long = underBudget(250, () => readFeed(feed));
  assert.equal(long.docs.length, 1);
  assert.deepEqual(long.docs[0].doc.meta, { source: 'https://blog.example/long' });
  assert.deepEqual(long.notices, []);

  const open = `<rss><x ${run} scheme = 's' term="${run}`;
  const { root, cut } = underBudget(250, () => parseFeed(open, meterFor()));
  assert.equal(cut, 0);
  assert.deepEqual([...root.kids[0].attrs], [['scheme', 's']]);
});

test('20,000 closing tags no open element has, under 20,000 open ones, are passed over without a walk down the stack', () => {
  // Before, each one walked the whole stack: about 2 s here, with a budget raised past the default.
  const feed = `<rss><channel><item><title>Kept</title>${'<a>'.repeat(20_000)}${'</b>'.repeat(20_000)}</item></channel></rss>`;
  const got = underBudget(250, () => readFeed(feed, { budget: 1e12 }));
  assert.deepEqual(got.docs.map((d) => [d.name, d.doc.title]), [['kept', 'Kept']]);
  assert.deepEqual(got.notices, []);
});

test('an xhtml title left open ends where its entry closes, not at the end of the feed', () => {
  const two = readFeed('<feed><entry><title type="xhtml"><b>One</b></entry><entry><title>Two</title></entry></feed>');
  assert.deepEqual(two.docs.map((d) => d.doc.title), ['One', 'Two']);

  // Before, each of 10,000 read the rest of the feed as its title: about 5 s, and titles 20,000 long.
  const feed = `<feed>${'<entry><title type="xhtml">x</entry>'.repeat(10_000)}</feed>`;
  const got = underBudget(250, () => readFeed(feed));
  assert.equal(got.docs.length, 10_000);
  assert.deepEqual(got.docs.map((d) => d.doc.title), Array(10_000).fill('x'));
  assert.deepEqual(got.notices, []);
});

test("the feed's own author name is read once, not again for each of 10,000 entries without one", () => {
  // Before, each entry read the feed's 200,000-character <name> again: about 28 s.
  const name = 'a '.repeat(100_000);
  const feed = `<feed><author><name>${name}</name></author>${'<entry/>'.repeat(9_999)}<entry><author><name>Own</name></author></entry></feed>`;
  const got = underBudget(250, () => readFeed(feed));
  assert.equal(got.docs.length, 10_000);
  const authors = got.docs.map((d) => d.doc.meta.author);
  assert.deepEqual(authors.slice(0, 9_999), Array(9_999).fill(name.trim()));
  assert.equal(authors[9_999], 'Own');
  assert.deepEqual(got.notices, []);
});
