import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { buildFeed, readDocs } from '../examples/feed/src/feed.mjs';

// The feed example's Atom feed, run against the workspace packages so the example cannot rot.
// Importing it writes nothing: only `npm start` in examples/feed writes feed.xml.

const example = new URL('../examples/feed/', import.meta.url);
const samples = readDocs(new URL('docs/', example));
const opts = { base: 'https://example.com/notes', title: 'Release notes' };
const entries = (xml) => [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]);
const field = (entry, tag) => entry.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1];
const unescape = (s) => s.replace(/&(lt|gt|quot|apos|amp);/g, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e]);

test('the samples give a feed with three entries, newest first, each with its title, date, summary and h1', () => {
  assert.deepEqual(samples.map((s) => s.name), ['release-1-0', 'release-1-1', 'release-1-2']);
  const { xml, warnings } = buildFeed(samples, opts);
  assert.deepEqual(warnings, []);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom">'), xml);
  assert.match(xml, /<title>Release notes<\/title>/);
  const list = entries(xml);
  assert.equal(list.length, 3);
  const byDate = [...samples].sort((a, b) => b.doc.meta.date.localeCompare(a.doc.meta.date));
  list.forEach((entry, i) => {
    const { name, doc } = byDate[i];
    assert.equal(field(entry, 'title'), doc.title);
    assert.equal(field(entry, 'updated'), `${doc.meta.date}T00:00:00Z`);
    assert.match(entry, new RegExp(`<link href="https://example.com/notes/${name}.html"/>`));
    const summary = unescape(field(entry, 'summary'));
    assert.ok(summary.length > 0 && [...summary].length <= 160, summary);
    const content = field(entry, 'content');
    assert.ok(!content.includes('<'), 'content is escaped');
    assert.ok(unescape(content).startsWith(`<h1>${doc.title}</h1>`), content);
  });
  assert.equal(field(xml.split('<entry>')[0], 'updated'), '2026-11-25T00:00:00Z');
  assert.ok(unescape(field(list[0], 'summary')).endsWith('…'), 'the long first paragraph is cut');
});

test('a title with & and < is escaped everywhere it appears', () => {
  const doc = { title: 'Fish & <chips>', meta: { date: '2026-01-02' }, blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'a < b & c' }] }] };
  const { xml } = buildFeed([{ name: 'fish', doc }], { ...opts, title: 'Q & A <news>' });
  assert.match(xml, /<title>Q &amp; A &lt;news&gt;<\/title>/);
  const [entry] = entries(xml);
  assert.equal(field(entry, 'title'), 'Fish &amp; &lt;chips&gt;');
  assert.equal(field(entry, 'summary'), 'a &lt; b &amp; c');
  assert.ok(unescape(field(entry, 'content')).startsWith('<h1>Fish &amp; &lt;chips&gt;</h1>'));
  assert.ok(!/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;)/.test(xml), 'no bare & in the XML');
});

test('a doc with no date is left out and named in the warnings', () => {
  const undated = { name: 'draft', doc: { title: 'Draft', blocks: [] } };
  const { xml, warnings } = buildFeed([...samples, undated], opts);
  assert.equal(entries(xml).length, 3);
  assert.ok(!xml.includes('Draft'));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^draft: /);
});

test('importing the module writes nothing', async () => {
  const list = () => fs.readdirSync(example, { recursive: true }).sort();
  const before = list();
  await import('../examples/feed/src/feed.mjs?fresh');
  assert.deepEqual(list(), before);
});
