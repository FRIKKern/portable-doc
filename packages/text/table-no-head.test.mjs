import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const doc = [{ type: 'table', rows: [[[t('a')], [t('1')]], [[t('b')], [t('2')]]] }];

test('a table with no head reads back from its own Markdown with no head', () => {
  assert.deepEqual(fromMarkdown(toMarkdown(doc)), doc);
});

test('round-trip mode keeps a head-less table as Markdown, not a portabledoc fence', () => {
  const { markdown, lost } = toMarkdown(doc, { mode: 'round-trip' });
  assert.doesNotMatch(markdown, /portabledoc/);
  assert.deepEqual(lost, []);
  assert.deepEqual(fromMarkdown(markdown), doc);
});

test('a header row whose cells are all blank imports as no head', () => {
  assert.deepEqual(fromMarkdown('|  |   |\n| --- | --- |\n| x | y |\n'), [{ type: 'table', rows: [[[t('x')], [t('y')]]] }]);
});

test('a header row with words in one cell is kept whole, its blank cell too', () => {
  assert.deepEqual(fromMarkdown('| a | |\n| --- | --- |\n| x | y |\n'), [{ type: 'table', head: [[t('a')], []], rows: [[[t('x')], [t('y')]]] }]);
});
