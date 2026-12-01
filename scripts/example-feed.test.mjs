import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { renderPortableDocument } from '@portable-doc/react';
import { buildFeed } from '../examples/feed/src/feed.mjs';

// The feed example: an Atom feed from a folder of dated docs, newest first. Importing it writes
// nothing: only `npm start` in examples/feed writes feed.xml.

const example = new URL('../examples/feed/', import.meta.url);
const docsDir = new URL('docs/', example);
const files = fs.readdirSync(docsDir).filter((f) => f.endsWith('.json')).sort();
const docs = files.map((f) => ({ name: f.slice(0, -'.json'.length), doc: JSON.parse(fs.readFileSync(new URL(f, docsDir), 'utf8')) }));
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const all = (s, re) => [...s.matchAll(re)].map((m) => m[1]);

test('the samples give a <feed> with three <entry>, newest first, each with its title, date, summary and h1', () => {
  const { xml, entries, warnings } = buildFeed(docs, { base: 'https://example.com/notes', title: 'Changelog' });
  assert.deepEqual(warnings, []);
  assert.match(xml, /^<\?xml version="1.0" encoding="utf-8"\?>\n<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">/);
  assert.match(xml, /<\/feed>\n$/);
  const blocks = all(xml, /<entry>([\s\S]*?)<\/entry>/g);
  assert.equal(blocks.length, 3);
  assert.deepEqual(entries.map((e) => e.name), ['slides', 'search', 'first-release']);
  assert.match(xml, /<feed[^>]*>\n  <title>Changelog<\/title>\n  <id>https:\/\/example.com\/notes\/<\/id>/);
  assert.match(xml, /\n  <updated>2026-12-01T00:00:00Z<\/updated>\n  <entry>/, 'the feed is as new as its newest entry');
  for (const [i, e] of entries.entries()) {
    const { doc } = docs.find((d) => d.name === e.name);
    const block = blocks[i];
    assert.equal(e.title, doc.title);
    assert.equal(unxml(all(block, /<title>([^<]*)<\/title>/g)[0]), doc.title);
    assert.equal(all(block, /<updated>([^<]*)<\/updated>/g)[0], `${doc.meta.date}T00:00:00Z`);
    assert.match(block, new RegExp(`<link href="https://example.com/notes/${e.name}.html"/>`));
    const summary = unxml(all(block, /<summary>([^<]*)<\/summary>/g)[0]);
    assert.ok(summary.length > 0 && [...summary].length <= 160, `${e.name} summary is 1 to 160 characters`);
    const content = all(block, /<content type="html">([^<]*)<\/content>/g)[0];
    assert.equal(unxml(content), renderPortableDocument(doc), `${e.name} content is its rendered HTML, escaped`);
    assert.match(unxml(content), new RegExp(`<h1[^>]*>${doc.title}</h1>`));
  }
  assert.match(entries[1].summary, /…$/, 'the long post is cut');
});

test('a title with & and < is escaped, and a doc with no date is left out and named in warnings', () => {
  const para = (value) => [{ type: 'heading', level: 1, text: value }];
  const { xml, entries, warnings } = buildFeed([
    { name: 'tea', doc: { title: 'Tea & <cakes>', meta: { date: '2026-11-01' }, blocks: para('Tea & <cakes>') } },
    { name: 'draft', doc: { title: 'Draft', blocks: para('Draft') } },
    { name: 'bad', doc: { title: 'Bad', meta: { date: 'soon' }, blocks: para('Bad') } },
  ], { title: 'A & B' });
  assert.deepEqual(entries.map((e) => e.name), ['tea']);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /^draft: /);
  assert.match(warnings[1], /^bad: /);
  assert.match(xml, /<title>Tea &amp; &lt;cakes&gt;<\/title>/);
  assert.match(xml, /<title>A &amp; B<\/title>/);
  assert.doesNotMatch(xml, /<cakes>/);
  assert.doesNotMatch(xml, /Draft|Bad/);
});

test('no dated docs give an empty, well-formed feed', () => {
  const { xml, entries, warnings } = buildFeed([{ name: 'x', doc: { blocks: [] } }]);
  assert.deepEqual(entries, []);
  assert.equal(warnings.length, 1);
  assert.doesNotMatch(xml, /<entry>/);
  assert.match(xml, /<updated>1970-01-01T00:00:00Z<\/updated>\n<\/feed>\n$/);
});

test('importing the module writes nothing', async () => {
  const list = () => fs.readdirSync(example, { recursive: true }).sort();
  const before = list();
  await import('../examples/feed/src/feed.mjs?fresh');
  assert.deepEqual(list(), before);
});
