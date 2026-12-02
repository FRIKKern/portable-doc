import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { meterFor } from '@portable-doc/text';
import { MAX_ENTRIES, importFeed, isFeed, readXml } from './feed-import.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-feed-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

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

// Every test here runs with a fetch that fails the test: the import reads the file and nothing else.
const realFetch = globalThis.fetch;
let fetched = 0;
globalThis.fetch = async () => {
  fetched++;
  throw new Error('the feed import fetched an address');
};
after(() => {
  globalThis.fetch = realFetch;
  assert.equal(fetched, 0, 'fetch was called');
});

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel><title>Fox blog</title><link>https://blog.example/</link>
<item>
  <title>Hello &amp; welcome</title><link>https://blog.example/hello</link>
  <dc:creator><![CDATA[Ada]]></dc:creator><pubDate>Mon, 02 Nov 2026 09:30:00 +0100</pubDate>
  <category><![CDATA[News]]></category><category>Foxes</category>
  <description>Short.</description>
  <content:encoded><![CDATA[<h2>Start</h2><p>The <strong>quick</strong> fox.</p><img src="https://cdn.example/fox.png" alt="A fox">]]></content:encoded>
</item>
<item>
  <title>Hello &amp; welcome</title><link>https://blog.example/hello-again</link><pubDate>Tue, 03 Nov 2026 10:00:00 GMT</pubDate>
  <description>&lt;p&gt;Second &lt;em&gt;post&lt;/em&gt;.&lt;/p&gt;</description>
</item>
</channel></rss>
`;

test('a two-item RSS imports into two docs with titles, dates, authors, tags and their HTML as blocks, images at their addresses', async () => {
  const out = path.join(tmp, 'rss-out');
  const r = await call(['import', put('blog.rss', RSS), '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const docs = docsIn(out);
  assert.deepEqual(Object.keys(docs), ['hello-welcome-2.json', 'hello-welcome.json']);
  const [first, second] = [docs['hello-welcome.json'], docs['hello-welcome-2.json']];
  assert.equal(first.title, 'Hello & welcome');
  assert.deepEqual(first.meta, { author: 'Ada', tags: ['News', 'Foxes'], date: '2026-11-02T08:30:00Z', source: 'https://blog.example/hello' });
  assert.deepEqual(types(first), ['heading', 'paragraph', 'image']);
  assert.deepEqual(first.blocks[2], { type: 'image', src: 'https://cdn.example/fox.png', alt: 'A fox' });
  assert.deepEqual(second.meta, { date: '2026-11-03T10:00:00Z', source: 'https://blog.example/hello-again' });
  assert.deepEqual(types(second), ['paragraph']);
  for (const doc of [first, second]) assert.deepEqual(validate(doc), { ok: true });
});

test('a two-entry Atom feed imports into two docs; the feed author stands in for an entry without one', async () => {
  const atom = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Notes</title><author><name>Feed Author</name></author>
  <entry><title type="html">First &lt;em&gt;note&lt;/em&gt;</title><link rel="alternate" href="https://notes.example/first"/>
    <updated>2026-10-05T00:00:00Z</updated><published>2026-10-01T12:00:00+02:00</published>
    <author><name>Bo</name></author><category term="ideas"/><category term="ideas"/>
    <content type="html">&lt;p&gt;One &lt;a href="https://x.example/"&gt;link&lt;/a&gt;.&lt;/p&gt;</content></entry>
  <entry><title>Second</title><id>tag:notes.example,2026:2</id><updated>2026-10-06T00:00:00Z</updated>
    <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><ul><li>a</li><li>b</li></ul></div></content></entry>
</feed>`;
  const out = path.join(tmp, 'atom-out');
  const got = importFeed(put('notes.atom', atom), out);
  assert.equal(got.error, undefined, got.error?.message);
  const docs = docsIn(out);
  assert.deepEqual(Object.keys(docs), ['first-note.json', 'second.json']);
  assert.equal(docs['first-note.json'].title, 'First note');
  assert.deepEqual(docs['first-note.json'].meta, { author: 'Bo', tags: ['ideas'], date: '2026-10-01T10:00:00Z', source: 'https://notes.example/first' });
  assert.deepEqual(types(docs['first-note.json']), ['paragraph']);
  assert.deepEqual(docs['second.json'].meta, { author: 'Feed Author', date: '2026-10-06T00:00:00Z' });
  assert.deepEqual(types(docs['second.json']), ['list']);
});

test('a feed written by portable-doc feed imports back to docs with the same titles and dates', async () => {
  const blog = path.join(tmp, 'round');
  fs.mkdirSync(blog);
  fs.writeFileSync(path.join(blog, 'a.json'), JSON.stringify({ title: 'Tom & Jerry <3', meta: { date: '2026-11-01' }, blocks: [{ type: 'paragraph', text: 'Fish&chips here.' }] }));
  fs.writeFileSync(path.join(blog, 'b.json'), JSON.stringify({ title: 'Second post', meta: { published: '2026-12-01T09:30:00+01:00' }, blocks: [{ type: 'paragraph', text: 'More words.' }] }));
  const written = await call(['feed', blog, '--base-url', 'https://example.org/blog', '-o', path.join(tmp, 'round.xml')]);
  assert.equal(written.status, 0, written.stderr);
  assert.ok(isFeed(path.join(tmp, 'round.xml')), 'a .xml whose root is <feed> is a feed');
  const out = path.join(tmp, 'round-out');
  const r = await call(['import', path.join(tmp, 'round.xml'), '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const back = Object.values(docsIn(out)).map((d) => [d.title, Date.parse(d.meta.date)]).sort();
  assert.deepEqual(back, [['Second post', Date.parse('2026-12-01T09:30:00+01:00')], ['Tom & Jerry <3', Date.parse('2026-11-01')]]);
});

test('no entries, another root, and a Confluence .xml are refused or left to their own importer', async () => {
  const none = await call(['import', put('empty.rss', '<rss><channel><title>x</title></channel></rss>'), '-o', path.join(tmp, 'none')]);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /no <item> in the feed/);
  const other = await call(['import', put('page.atom', '<html><body>hi</body></html>'), '-o', path.join(tmp, 'other')]);
  assert.equal(other.status, 2);
  assert.match(other.stderr, /not an RSS or Atom feed: its root is <html>/);
  assert.equal(isFeed(put('page.xml', '<p>Hi <ac:link><ri:page ri:content-title="Home"/></ac:link></p>')), false);
});

test('hostile feeds are cut by the work meter, each well under a second; past MAX_ENTRIES the rest is left out', () => {
  const head = '<rss><channel><item><title>t</title><description>d</description></item><item><title>deep</title>';
  const cases = {
    nested: `${head}${'<a>'.repeat(100_000)}x${'</a>'.repeat(100_000)}</item></channel></rss>`,
    line: `${head}<description>${'word '.repeat(2_000_000)}</description></item></channel></rss>`,
    repeats: `${head}${'<x/>'.repeat(500_000)}</item></channel></rss>`,
    closes: `${head}${'<b>'.repeat(1000)}${'</nope>'.repeat(200_000)}</item></channel></rss>`,
  };
  for (const [name, text] of Object.entries(cases)) {
    const file = put(`${name}.rss`, text);
    const got = underBudget(1000, () => importFeed(file, path.join(tmp, `hostile-${name}`), { limits: { budget: 4_000_000 } }));
    assert.equal(got.error, undefined, `${name}: ${got.error?.message}`);
    assert.ok(got.notices.some((n) => n.code === 'import_work_spent' && n.rule === 'budget'), `${name}: cut by the meter`);
    assert.equal(got.docs.length, 1, `${name}: the entry before the cut is kept`);
  }
  // 100,000 nested elements reach the default budget too, well before their end.
  const { cut } = underBudget(1000, () => readXml(cases.nested, meterFor()));
  assert.ok(cut !== undefined && cut < cases.nested.length / 10, 'deep nesting is cut');

  assert.equal(MAX_ENTRIES, 10_000);
  const many = put('many.rss', `<rss><channel>${'<item><title>same</title></item>'.repeat(50_000)}</channel></rss>`);
  const got = underBudget(1000, () => importFeed(many, path.join(tmp, 'many'), { max: 3 }));
  assert.deepEqual(got.docs.map((d) => path.basename(d.output)), ['same.json', 'same-2.json', 'same-3.json']);
  assert.ok(got.notices.some((n) => n.code === 'feed_entries_left_out'));
});
