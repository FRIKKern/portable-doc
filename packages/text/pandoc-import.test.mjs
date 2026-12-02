// Pandoc Markdown's extras import (pandoc-import.js): fenced divs as callouts, definition lists as
// lists, simple and grid tables as tables, line blocks as paragraphs with hard breaks, and
// citations as inline code with one notice; in a fence they stay code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMarkdown, readMarkdown } from './index.js';
import { parsedWork } from './from-markdown.js';
import { planText } from './import-work.js';

const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const b = (value) => ({ type: 'strong', children: [t(value)] });
const right = (value) => ({ content: [t(value)], align: 'right' });
const read = (md) => {
  const blocks = fromMarkdown(md);
  assert.deepEqual(validate({ blocks }), { ok: true }, md);
  return blocks;
};

const DOC = [
  '::: {.callout-warning title="Careful"}',
  '- Back up first.',
  '- Then upgrade.',
  ':::',
  '',
  'Apple',
  ':   A red fruit.',
  '',
  'Pear',
  ':   A green fruit.',
  '',
  'Plum',
  ':   A purple fruit.',
  '',
  'Fruit      Qty',
  '-------  -----',
  'apple        3',
  'pear        12',
  '',
  '+--------+-------+',
  '| Name   | Notes |',
  '+========+=======+',
  '| Ann    | first |',
  '|        | line  |',
  '+--------+-------+',
  '',
  '| The first line',
  '| the second',
  '',
  'As shown [@smith2020, p. 4] and [-@doe2019].',
].join('\n');

test('a Quarto callout, a definition list, a simple and a grid table, a line block and citations import as callout, list, tables, hard breaks and code', () => {
  assert.deepEqual(read(DOC), [
    {
      type: 'callout',
      tone: 'warning',
      title: 'Careful',
      content: [],
      slots: { body: [{ type: 'list', ordered: false, items: [[t('Back up first.')], [t('Then upgrade.')]] }] },
    },
    {
      type: 'list',
      ordered: false,
      items: [[b('Apple'), t(' A red fruit.')], [b('Pear'), t(' A green fruit.')], [b('Plum'), t(' A purple fruit.')]],
    },
    { type: 'table', head: [[t('Fruit')], right('Qty')], rows: [[[t('apple')], right('3')], [[t('pear')], right('12')]] },
    { type: 'table', head: [[t('Name')], [t('Notes')]], rows: [[[t('Ann')], [t('first line')]]] },
    p('The first line\nthe second'),
    {
      type: 'paragraph',
      content: [t('As shown '), { type: 'code', value: '[@smith2020, p. 4]' }, t(' and '), { type: 'code', value: '[-@doe2019]' }, t('.')],
    },
  ]);
  assert.deepEqual(readMarkdown(DOC).notices, [{ code: 'citations_kept_as_code', path: '/blocks', line: 30, lines: 1, keys: ['smith2020', 'doe2019'] }]);
  assert.ok(planText(DOC).work >= parsedWork(DOC), 'the work counted from the text covers what the parse does');
});

test('in a fence the same text stays code', () => {
  assert.deepEqual(read(`\`\`\`md\n${DOC}\n\`\`\``), [{ type: 'code', value: DOC, lang: 'md' }]);
  assert.deepEqual(readMarkdown(`\`\`\`md\n${DOC}\n\`\`\``).notices, []);
});

test('a callout takes its first heading as title, divs nest by colons or by count, and any other class is unwrapped with a notice', () => {
  assert.deepEqual(read(':::: {.callout-tip}\n## Fast path\nUse the cache.\n\n::: {.note}\nInner.\n:::\n::::'), [
    { type: 'callout', tone: 'success', title: 'Fast path', content: [t('Use the cache.')], slots: { body: [{ type: 'callout', tone: 'info', content: [t('Inner.')] }] } },
  ]);
  assert.deepEqual(read('::: {.warning}\n::: {.tip}\nInner.\n:::\nOuter.\n:::'), [
    { type: 'callout', tone: 'warning', content: [], slots: { body: [{ type: 'callout', tone: 'success', content: [t('Inner.')] }, p('Outer.')] } },
  ]);
  const unwrapped = readMarkdown('::: {#refs .columns}\nKept.\n:::');
  assert.deepEqual(unwrapped.blocks, [p('Kept.')]);
  assert.deepEqual(unwrapped.notices, [{ code: 'fenced_div_unwrapped', path: '/blocks/0', line: 1, lines: 3, attributes: '#refs .columns' }]);
});

test('a simple table with no head sits between two rules, and colons in a grid rule align its columns', () => {
  assert.deepEqual(read('-----  -----\na      b\n-----  -----'), [{ type: 'table', rows: [[[t('a')], [t('b')]]] }]);
  const center = (value) => ({ content: [t(value)], align: 'center' });
  assert.deepEqual(read('+-----+-----+\n| a   | b   |\n+:===:+====:+\n| c   | d   |\n+-----+-----+'), [
    { type: 'table', head: [center('a'), right('b')], rows: [[center('c'), right('d')]] },
  ]);
});
