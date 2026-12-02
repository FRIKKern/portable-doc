// SPDX-License-Identifier: Apache-2.0
// Pandoc Markdown's extras import (pandoc-import.js): fenced-div callouts, definition lists, simple
// and grid tables, line blocks and citations, each read as the blocks the import already makes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { PANDOC_CITATIONS_KEPT, PANDOC_DIV_UNWRAPPED, readMarkdown } from './index.js';

const words = (nodes) => nodes.map((n) => n.value ?? words(n.children ?? [])).join('');
const cell = (c) => (Array.isArray(c) ? { text: words(c) } : { text: words(c.content), align: c.align });

const PAGE = [
  '::: {.callout-warning title="Careful"}', //  1
  '- one',
  '- two',
  ':::',
  '',
  'Apple', //                                    6
  ': A red fruit.',
  '',
  'Banana',
  '',
  ':   A yellow fruit.',
  '',
  'Cherry',
  ': A small fruit.',
  '',
  '  Right   Left', //                          16
  '-------   ------',
  '      1   a',
  '     22   bb',
  '',
  '+--------+--------+', //                     21
  '| Name   | Note   |',
  '+========+========+',
  '| x      | first  |',
  '|        | second |',
  '+--------+--------+',
  '| y      | z      |',
  '+--------+--------+',
  '',
  '| The first line', //                        30
  '| the second line',
  '',
  'See [@smith2020, p. 4] and [-@doe2021].', // 33
  '',
].join('\n');

test('a Pandoc page imports as a callout, a list of bold terms, two tables, a paragraph with breaks and a citation notice', () => {
  const { blocks, notices } = readMarkdown(PAGE);
  assert.ok(validate({ blocks }).ok);
  assert.deepEqual(blocks.map((b) => b.type), ['callout', 'list', 'table', 'table', 'paragraph', 'paragraph']);

  const [callout, list, simple, grid, lines, cites] = blocks;
  assert.equal(callout.tone, 'warning');
  assert.equal(callout.title, 'Careful');
  assert.deepEqual(callout.slots.body.map((b) => b.type), ['list']);
  assert.deepEqual(callout.slots.body[0].items.map(words), ['one', 'two']);

  assert.equal(list.ordered, false);
  assert.deepEqual(list.items.map((it) => it[0].type), ['strong', 'strong', 'strong']);
  assert.deepEqual(list.items.map(words), ['Apple A red fruit.', 'Banana A yellow fruit.', 'Cherry A small fruit.']);

  assert.deepEqual(simple.head.map(cell), [{ text: 'Right', align: 'right' }, { text: 'Left' }]);
  assert.deepEqual(simple.rows.map((r) => r.map(cell)), [[{ text: '1', align: 'right' }, { text: 'a' }], [{ text: '22', align: 'right' }, { text: 'bb' }]]);

  assert.deepEqual(grid.head.map(cell), [{ text: 'Name' }, { text: 'Note' }]);
  assert.deepEqual(grid.rows.map((r) => r.map(cell)), [[{ text: 'x' }, { text: 'first second' }], [{ text: 'y' }, { text: 'z' }]]);

  assert.equal(words(lines.content), 'The first line\nthe second line');

  assert.deepEqual(cites.content.filter((n) => n.type === 'code').map((n) => n.value), ['[@smith2020, p. 4]', '[-@doe2021]']);
  assert.deepEqual(notices, [{ code: PANDOC_CITATIONS_KEPT, path: '/blocks', line: 33, lines: 1, keys: ['smith2020', 'doe2021'] }]);
});

test('the same page in a fence stays code', () => {
  const fenced = '```markdown\n' + PAGE + '```\n';
  const { blocks, notices } = readMarkdown(fenced);
  assert.deepEqual(blocks, [{ type: 'code', value: PAGE.replace(/\n+$/, ''), lang: 'markdown' }]);
  assert.deepEqual(notices, []);
});

test('a div titled by its first heading, divs nested with equal colons, and a div of no tone', () => {
  const md = [
    '::: {.note}', //                 1
    '## Heads up',
    'Body.',
    ':::',
    '',
    '::: {.tip}', //                  6
    '::: {.callout-caution}',
    'Inner.',
    ':::',
    ':::',
    '',
    '::: {.columns #main}', //       12
    'Kept words.',
    ':::',
    '',
  ].join('\n');
  const { blocks, notices } = readMarkdown(md);
  assert.ok(validate({ blocks }).ok);
  assert.deepEqual(blocks.map((b) => b.type), ['callout', 'callout', 'paragraph']);
  assert.equal(blocks[0].tone, 'info');
  assert.equal(blocks[0].title, 'Heads up');
  assert.equal(words(blocks[0].content), 'Body.');
  assert.equal(blocks[1].tone, 'success');
  assert.deepEqual(blocks[1].slots.body.map((b) => [b.type, b.tone]), [['callout', 'danger']]);
  assert.equal(words(blocks[1].slots.body[0].content), 'Inner.');
  assert.equal(words(blocks[2].content), 'Kept words.');
  assert.deepEqual(notices, [{ code: PANDOC_DIV_UNWRAPPED, path: '/blocks', line: 12, lines: 3, classes: ['columns'] }]);
});

test('a pipe table, a GFM line of dashes and a mail address read as before', () => {
  const md = '| a | b |\n| --- | ---: |\n| 1 | 2 |\n\nText\n\n- - -\n\nMail me@example.com [me@example.com].\n';
  const { blocks, notices } = readMarkdown(md);
  assert.deepEqual(blocks.map((b) => b.type), ['table', 'paragraph', 'divider', 'paragraph']);
  assert.ok(blocks[0].rows[0].every(Array.isArray), 'a GFM table keeps plain cells');
  assert.deepEqual(notices, []);
});
