import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, readMarkdown } from './index.js';

const heading = (level, value, id) => ({ type: 'heading', level, ...(id === undefined ? {} : { id }), content: [{ type: 'text', value }] });

test("Pandoc's '## Setup {#setup .unnumbered}' imports with id setup and text Setup", () => {
  assert.deepEqual(fromMarkdown('## Setup {#setup .unnumbered}'), [heading(2, 'Setup', 'setup')]);
  assert.deepEqual(readMarkdown('## Setup {#setup .unnumbered}').blocks, [heading(2, 'Setup', 'setup')]);
  assert.deepEqual(fromMarkdown('## Setup {.unnumbered #setup lang=en}'), [heading(2, 'Setup', 'setup')]);
  assert.deepEqual(fromMarkdown('## Setup {#setup title="Two words"}'), [heading(2, 'Setup', 'setup')]);
});

test("kramdown's '## Setup {: #setup}' imports with id setup and text Setup", () => {
  assert.deepEqual(fromMarkdown('## Setup {: #setup}'), [heading(2, 'Setup', 'setup')]);
  assert.deepEqual(fromMarkdown('## Setup {:#setup .x}'), [heading(2, 'Setup', 'setup')]);
});

test("'## Setup {.unnumbered}' with no #id keeps its text whole", () => {
  assert.deepEqual(fromMarkdown('## Setup {.unnumbered}'), [heading(2, 'Setup {.unnumbered}')]);
  assert.deepEqual(fromMarkdown('## Setup {: .x}'), [heading(2, 'Setup {: .x}')]);
});

test('a block with two ids or a part that is no attribute stays as text', () => {
  for (const md of ['## Setup {#a #b}', '## Setup {#a b}', '## Setup {#a .}', '## Setup {: #a b}']) {
    assert.equal(JSON.stringify(fromMarkdown(md)).includes('"id"'), false, md);
  }
});

test("'## A {#a}' then '## B {#a .x}' keeps the second's braces as text", () => {
  const blocks = fromMarkdown('## A {#a}\n\n## B {#a .x}');
  assert.deepEqual(blocks, [heading(2, 'A', 'a'), heading(2, 'B {#a .x}')]);
  assert.equal(validate(blocks).ok, true);
});
