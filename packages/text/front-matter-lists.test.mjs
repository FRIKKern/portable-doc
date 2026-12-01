import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { readMarkdown, toMarkdown } from './index.js';

const keys = (md) => readMarkdown(md).front?.keys;
const blocks = [{ type: 'paragraph', content: [{ type: 'text', value: 'Body.' }] }];

test('a flow list and a block list of plain strings both read into keys as an array', () => {
  assert.deepEqual(keys('---\ntags: [docs, guide]\n---\nText\n'), { tags: ['docs', 'guide'] });
  assert.deepEqual(keys('---\ntags:\n  - docs\n  - guide\n---\nText\n'), { tags: ['docs', 'guide'] });
  assert.deepEqual(keys('---\ntags:\n- docs\n- guide\nauthor: Ada\n---\n'), { tags: ['docs', 'guide'], author: 'Ada' });
  assert.deepEqual(keys("---\ntags: ['a, b', \"c\", it's] # note\n---\n"), { tags: ['a, b', 'c', "it's"] });
  assert.deepEqual(keys('---\ntags: []\n---\n'), { tags: [] });
  assert.equal(readMarkdown('---\ntags: [docs, guide]\n---\nText\n').blocks[0].type, 'paragraph');
});

test('a list that is not all plain strings, or a list title, leaves keys unset', () => {
  for (const odd of ['tags: [1, {a: b}]', 'tags: [docs, 2]', 'tags: [a: b]', 'tags: [[a]]', 'tags: [a, b', 'tags: [a, ]', 'tags:', 'tags:\n  - a\n    - b', 'tags:\n  - [a]', 'tags:\n  - a: b', 'tags:\n  - 3', 'title: [a, b]']) {
    assert.equal(keys(`---\n${odd}\n---\nText\n`), null, odd);
  }
});

test('round-trip toMarkdown writes a meta list of strings as [a, b] and it reads back equal', () => {
  const doc = { title: 'Guide', meta: { tags: ['docs', 'guide'], odd: ['a, b', "it's", 'yes', ''] }, blocks };
  const { markdown, lost } = toMarkdown(doc, { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.ok(markdown.startsWith("---\ntitle: Guide\ntags: [docs, guide]\nodd: ['a, b', 'it''s', 'yes', '']\n---\n"), markdown);
  assert.deepEqual(keys(markdown), { title: 'Guide', ...doc.meta });
  assert.ok(toMarkdown(doc, { frontMatter: true }).startsWith('---\ntitle: Guide\ntags: [docs, guide]\n'));
  const bad = toMarkdown({ title: ['a'], meta: { n: ['a', 1], br: ['a\nb'] }, blocks }, { mode: 'round-trip' });
  assert.deepEqual(bad.lost.map((l) => l.path), ['/title', '/meta/n', '/meta/br']);
});

test('the MCP import_markdown tool keeps a tags list in meta', async () => {
  const reply = await callTool({}, 'import_markdown', { markdown: '---\ntitle: T\ntags: [docs, guide]\n---\n# Plan\n' });
  assert.deepEqual(reply.structuredContent.doc.meta, { tags: ['docs', 'guide'] });
  assert.deepEqual(reply.structuredContent.notices, []);
});
