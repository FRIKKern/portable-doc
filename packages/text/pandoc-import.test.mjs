// SPDX-License-Identifier: Apache-2.0
// Pandoc Markdown's extras import (pandoc-import.js): fenced-div callouts, definition lists, simple
// and grid tables, line blocks and citations, each read as the blocks the import already makes.
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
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


// `body` (a module's code, `T` this package's exports) run in a child node whose heap is capped at
// `mb` MB: it ends with an error, and the test fails, when the work needs more than that.
const withinHeap = (mb, body) => {
  // The code goes in on stdin, not as an argument: Linux refuses one argument over 128 kB (E2BIG), and the
  // attack pages are larger than that.
  const code = `const T = await import(${JSON.stringify(new URL('./index.js', import.meta.url).href)});\n${body}`;
  const run = spawnSync(process.execPath, [`--max-old-space-size=${mb}`, '--input-type=module'], {
    input: code,
    encoding: 'utf8',
    maxBuffer: 1 << 20,
    timeout: 120_000, // hang deadline: a child that never ends fails the test
  });
  assert.equal(run.error, undefined, `the child could not run: ${run.error?.message}`);
  assert.equal(run.status, 0, `the child needed more than ${mb} MB of heap or failed: ${String(run.stderr).slice(-400)}`);
};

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

test('a simple table with a wide rule line is charged its cells before it is written: 5 kB of 1,500 columns ends in the budget notice, fast and small', () => {
  const md = `h\n${'-- '.repeat(1500)}\n${'a\n'.repeat(300)}`;
  const { blocks, notices } = underBudget(1000, () => readMarkdown(md));
  withinHeap(64, `T.readMarkdown(${JSON.stringify(md)});`);
  // 301 rows of 1,500 cells pass the budget: the table and the rest are plain text, every word, with one notice.
  assert.deepEqual(notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/0', line: 1, lines: 302 }]);
  assert.equal(blocks.length, 1);
  assert.match(blocks[0].content[0].value, /^h -- -- .* -- a a .* a$/);
  // The same width with a header of words and a few rows stays a table, each row padded to its columns.
  const head = Array.from({ length: 1500 }, (_, k) => `c${k}`.padEnd(5)).join(' ');
  const rule = Array.from({ length: 1500 }, () => '-----').join(' ');
  const small = readMarkdown(`${head}\n${rule}\nx\n`);
  assert.equal(small.blocks[0].type, 'table');
  assert.equal(small.blocks[0].head.length, 1500);
  assert.deepEqual(small.blocks[0].rows[0].slice(0, 2), [[{ type: 'text', value: 'x' }], []]);
  assert.equal(small.blocks[0].rows[0].length, 1500);
});

test('fenced divs nested past MAX_DIV_DEPTH keep their fence lines as text, with one nesting notice, so the colons stay linear: 10,000 deep returns within 1 s', () => {
  const d = 10_000;
  const md = `::: {.note}\n${':::: x ::::\n'.repeat(d)}${'::::\n'.repeat(d)}:::\n`;
  const { blocks, notices } = underBudget(1000, () => readMarkdown(md));
  assert.equal(validate({ blocks }).ok, true);
  // The div at depth 32 (line 33) is the first kept as text; its lines run to its close.
  const nesting = notices.filter((n) => n.code === 'nesting_kept_as_text');
  assert.deepEqual(nesting[0], { code: 'nesting_kept_as_text', path: '/blocks', line: 33, lines: 2 * (d - 31) });
  assert.equal(nesting.filter((n) => n.path === '/blocks').length, 1);
  // Its fence lines are words now, every one.
  assert.equal(JSON.stringify(blocks).split(':::: x ::::').length - 1, d - 31);
  // Shallow nesting is read as before: a note in a tip, each with its colons.
  const two = readMarkdown('::: {.tip}\n::: {.note}\ninner\n:::\n:::\n').blocks;
  assert.deepEqual([two[0].type, two[0].tone, two[0].slots?.body?.[0]?.type ?? two[0].content[0]?.type], ['callout', 'success', 'callout']);
});

test('a line block that fails is read once, not again from each line inside it, and its lines are charged: 22,000 candidates finish in under 1 s', () => {
  const md = `${' :::\n| a\n'.repeat(22_000)}| --- |\n`;
  const { blocks } = underBudget(1000, () => readMarkdown(md));
  assert.equal(validate({ blocks }).ok, true);
  underBudget(1000, () => readMarkdown(`${' :::\n| a\n'.repeat(22_000)}x\n`));
  // A line block still reads as before.
  assert.deepEqual(readMarkdown('| one\n| two\n').blocks, [{ type: 'paragraph', content: [{ type: 'text', value: 'one\ntwo' }] }]);
});

test('a callout heading or a brace div opener ending in a long run of spaces is read in one pass: under 1 s', () => {
  underBudget(1000, () => readMarkdown(`::: {.note}\n# a${' '.repeat(100_000)}x\n:::\n`));
  underBudget(1000, () => readMarkdown(`:::${' '.repeat(50_000)}{x}${' '.repeat(100_000)}y\n`));
  // The title still loses its closing #s and its {attributes}.
  assert.equal(readMarkdown('::: {.note}\n## Heads up ## {#h}\n\nbody\n:::\n').blocks[0].title, 'Heads up ##');
  assert.equal(readMarkdown('::: {.note}\n## Heads up ##\n\nbody\n:::\n').blocks[0].title, 'Heads up');
});

test('divs past MAX_DIV_DEPTH give one nesting notice for the text, however many siblings are too deep', () => {
  const { notices } = underBudget(1000, () => readMarkdown(`${'::: {.a}\n'.repeat(32)}${'::: {.b}\n:::\n'.repeat(15_000)}`));
  assert.equal(notices.filter((n) => n.code === 'nesting_kept_as_text').length, 1);
});
