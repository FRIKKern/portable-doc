import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

// Round-trip Markdown keeps a heading's id as ' {#id}', which import takes back off the line,
// instead of a portabledoc fence. An id import would not take keeps today's fence.

const ROUND_TRIP = { mode: 'round-trip' };
const heading = (level, value, id) => ({ type: 'heading', level, ...(id === undefined ? {} : { id }), content: [{ type: 'text', value }] });
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });

test("a heading with id install is written '## Install {#install}' and reads back with that id", () => {
  const doc = [heading(2, 'Install', 'install'), para('Run it.'), heading(3, 'Set it up', 'setup')];
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.ok(markdown.includes('## Install {#install}\n'), markdown);
  assert.ok(markdown.includes('### Set it up {#setup}\n'), markdown);
  assert.doesNotMatch(markdown, /portabledoc/);
  assert.deepEqual(fromMarkdown(markdown), doc);
});

test('a heading with its id in a callout is written with {#id} in the quote', () => {
  const doc = [{ type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Note' }], slots: { body: [heading(2, 'Inside', 'inside')] } }];
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.ok(markdown.includes('> ## Inside {#inside}\n'), markdown);
  assert.deepEqual(fromMarkdown(markdown), doc);
});

test('a heading id with a space or a brace, which import would not take, still comes out fenced', () => {
  for (const id of ['a b', 'a}b']) {
    const doc = [heading(2, 'Install', id)];
    const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
    assert.deepEqual(lost, [], id);
    assert.ok(markdown.startsWith('```portabledoc\n'), markdown);
    assert.ok(!markdown.includes(`{#${id}}`), markdown);
    assert.deepEqual(fromMarkdown(markdown), doc, id);
  }
});

test('of two headings with id x the first takes {#x}; the second keeps the fence path and is lost for its reused id', () => {
  const doc = [heading(2, 'A', 'x'), heading(2, 'B', 'x')];
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.ok(markdown.startsWith('## A {#x}\n'), markdown);
  assert.equal(markdown.split('{#x}').length, 2, markdown);
  assert.deepEqual(lost, [{ path: '/blocks/1', id: 'x', type: 'heading', reason: 'id' }]);
  assert.deepEqual(fromMarkdown(markdown), [heading(2, 'A', 'x'), heading(2, 'B')]);
});

test('a heading whose id a fence before it already uses is lost, and written without it', () => {
  const doc = [{ ...para('Fenced'), id: 'x' }, heading(2, 'A', 'x')];
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.ok(!markdown.includes('{#x}'), markdown);
  assert.deepEqual(lost, [{ path: '/blocks/1', id: 'x', type: 'heading', reason: 'id' }]);
});
