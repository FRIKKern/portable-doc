// SPDX-License-Identifier: Apache-2.0
// Pandoc's Markdown extras import as blocks (pandoc-import.js): a Quarto callout div as a callout,
// a definition list as a list of bold terms, simple and grid tables as tables, a line block as a
// paragraph with hard breaks, citations as inline code with one notice. In a fence nothing changes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { CITATIONS_KEPT_AS_CODE, FENCED_DIV_UNWRAPPED, readMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const b = (value) => ({ type: 'strong', children: [t(value)] });
const code = (value) => ({ type: 'code', value });
const right = (value) => ({ content: [t(value)], align: 'right' });
const read = (md) => {
  const result = readMarkdown(md);
  assert.deepEqual(validate({ blocks: result.blocks }), { ok: true }, md);
  return result;
};

const DOC = [
  '::: {.callout-warning title="Careful"}',
  '- one',
  '- two',
  ':::',
  '',
  'Apple',
  ':   A red fruit.',
  '',
  'Pear',
  '~   A green fruit.',
  '',
  'Plum',
  '',
  ':   A purple fruit.',
  '',
  '  Right     Left',
  '-------     ------',
  '     12     ab',
  '    123     cd',
  '',
  '+-------+-------+',
  '| Fruit | Price |',
  '+=======+=======+',
  '| Fig   | $1    |',
  '| ripe  |       |',
  '+-------+-------+',
  '',
  '| Roses are red',
  '| Violets are blue',
  '',
  'As [@smith2020, p. 4] and [-@doe99] say.',
].join('\n');

test('a Quarto callout, a definition list, a simple and a grid table, a line block and two citations import as blocks', () => {
  const { blocks, notices } = read(DOC);
  assert.deepEqual(blocks, [
    { type: 'callout', tone: 'warning', title: 'Careful', content: [], slots: { body: [{ type: 'list', ordered: false, items: [[t('one')], [t('two')]] }] } },
    {
      type: 'list',
      ordered: false,
      items: [
        [b('Apple'), t('\nA red fruit.')],
        [b('Pear'), t('\nA green fruit.')],
        [b('Plum'), t('\nA purple fruit.')],
      ],
    },
    { type: 'table', head: [right('Right'), [t('Left')]], rows: [[right('12'), [t('ab')]], [right('123'), [t('cd')]]] },
    { type: 'table', head: [[t('Fruit')], [t('Price')]], rows: [[[t('Fig\nripe')], [t('$1')]]] },
    { type: 'paragraph', content: [t('Roses are red\nViolets are blue')] },
    { type: 'paragraph', content: [t('As '), code('[@smith2020, p. 4]'), t(' and '), code('[-@doe99]'), t(' say.')] },
  ]);
  const line = DOC.split('\n').findIndex((l) => l.startsWith('As ')) + 1;
  assert.deepEqual(notices, [{ code: CITATIONS_KEPT_AS_CODE, path: '/blocks', line, lines: 1, keys: ['smith2020', 'doe99'] }]);
});

test('a callout takes the heading it opens with as its title, and a div of another class keeps its body with one notice', () => {
  const md = ['::::: {.callout-note}', '## Heads up', '::: {.sidebar}', 'Inside.', ':::', ':::::'].join('\n');
  const { blocks, notices } = read(md);
  assert.deepEqual(blocks, [{ type: 'callout', tone: 'info', title: 'Heads up', content: [t('Inside.')] }]);
  assert.deepEqual(notices, [{ code: FENCED_DIV_UNWRAPPED, path: '/blocks', line: 3, lines: 3, name: 'sidebar' }]);
});

test('in a fence the same text stays code', () => {
  const { blocks, notices } = read(`\`\`\`md\n${DOC}\n\`\`\``);
  assert.deepEqual(blocks, [{ type: 'code', value: DOC, lang: 'md' }]);
  assert.deepEqual(notices, []);
});
