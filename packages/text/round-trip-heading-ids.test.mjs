import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

// Round-trip mode writes a heading's id as ' {#id}', the form import takes as a heading's id,
// where that reads back; else the heading keeps its portabledoc fence.

const ROUND_TRIP = { mode: 'round-trip' };
const heading = (value, id) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }], id });
const fenceOf = (block) => toMarkdown([{ type: 'code', lang: 'portabledoc', value: JSON.stringify([block]) }]);

test('round-trip mode writes a heading with an id as ## Install {#install}, which import reads back as that id', () => {
  const doc = [heading('Install', 'install'), { type: 'paragraph', content: [{ type: 'text', value: 'Run it.' }] }];
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.match(markdown, /^## Install \{#install\}$/m);
  assert.doesNotMatch(markdown, /portabledoc/);
  assert.deepEqual(fromMarkdown(markdown), doc);
});

test('a heading id import would not take, with a space or a brace in it, keeps its fence', () => {
  for (const id of ['a b', 'a}b']) {
    const block = heading('Install', id);
    const { markdown, lost } = toMarkdown([block], ROUND_TRIP);
    assert.deepEqual(lost, [], id);
    assert.equal(markdown, fenceOf(block), id);
    assert.deepEqual(fromMarkdown(markdown), [block], id);
  }
});

test('two headings with one id: the first is written with {#x}; the second is never written with it, and is listed lost as a reused id', () => {
  const doc = [heading('A', 'x'), heading('B', 'x')];
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.equal(markdown.match(/\{#x\}/g)?.length, 1);
  assert.match(markdown, /^## A \{#x\}$/m);
  assert.deepEqual(lost, [{ path: '/blocks/1', id: 'x', type: 'heading', reason: 'id' }]);
  assert.deepEqual(fromMarkdown(markdown), [doc[0], { type: 'heading', level: 2, content: [{ type: 'text', value: 'B' }] }]);
});

test('readable Markdown is unchanged: no {#id} unless headingIds asks for it', () => {
  assert.equal(toMarkdown([heading('Install', 'install')]), '## Install\n');
});
