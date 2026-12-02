// A note's raw HTML <table> imports as a table block: its head row, its cells' links and marks, a
// column's align, and spans spread over empty cells; one holding a list or a table stays as its words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { HTML_TABLE_KEPT_AS_TEXT, HTML_TABLE_SPANS_SPREAD, fromMarkdown, readMarkdown, toMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const read = (md) => {
  const out = readMarkdown(md);
  assert.deepEqual(validate({ blocks: out.blocks }), { ok: true }, md);
  return out;
};

const NOTE = [
  '<table>',
  '  <tr><th>Name</th><th align="right">Score</th><th>Note</th></tr>',
  '  <tr><td><a href="https://example.com/a">Alpha</a></td><td>10</td><td><b>bold</b> and <code>x</code></td></tr>',
  '  <tr><td colspan="2">Both</td><td>last</td></tr>',
  '</table>',
].join('\n');

test('a th head row, a link, a bold cell, an align=right column and a colspan import as one table block', () => {
  const { blocks, notices } = read(NOTE);
  assert.deepEqual(blocks, [
    {
      type: 'table',
      head: [[t('Name')], { content: [t('Score')], align: 'right' }, [t('Note')]],
      rows: [
        [
          [{ type: 'link', href: 'https://example.com/a', children: [t('Alpha')] }],
          { content: [t('10')], align: 'right' },
          [{ type: 'strong', children: [t('bold')] }, t(' and '), { type: 'code', value: 'x' }],
        ],
        [[t('Both')], { content: [], align: 'right' }, [t('last')]],
      ],
    },
  ]);
  assert.deepEqual(notices, [{ code: HTML_TABLE_SPANS_SPREAD, path: '/blocks/0', line: 1, lines: 5 }]);
});

test('toMarkdown of the result writes a GFM table that reads back as a table', () => {
  const md = toMarkdown(fromMarkdown(NOTE));
  const lines = md.trim().split('\n');
  assert.equal(lines[0], '| Name | Score | Note |');
  assert.match(lines[1], /^\| -+:? \| -+:? \| -+:? \|$/);
  assert.ok(md.includes('[Alpha](https://example.com/a)'), md);
  assert.ok(md.includes('**bold**'), md);
  const [back] = fromMarkdown(md);
  assert.equal(back.type, 'table');
  assert.equal(back.head.length, 3);
  assert.equal(back.rows.length, 2);
});

test('thead comes first and tfoot last, a style text-align sets its column, and a rowspan spreads down', () => {
  const md = [
    '<table>',
    '<tfoot><tr><td>sum</td><td>3</td></tr></tfoot>',
    '<thead><tr><td>A</td><td style="color: red; text-align: center">B</td></tr></thead>',
    '<tbody>',
    '<tr><td rowspan="2">x</td><td>1</td></tr>',
    '<tr><td>2</td></tr>',
    '</tbody>',
    '</table>',
  ].join('\n');
  const center = (value) => ({ content: [t(value)], align: 'center' });
  const { blocks, notices } = read(md);
  assert.deepEqual(blocks, [
    {
      type: 'table',
      head: [[t('A')], center('B')],
      rows: [
        [[t('x')], center('1')],
        [[], center('2')],
        [[t('sum')], center('3')],
      ],
    },
  ]);
  assert.deepEqual(notices.map((n) => n.code), [HTML_TABLE_SPANS_SPREAD]);
});

test('a table with no th row has no head, and a cell keeps its <br> as a line break', () => {
  const { blocks, notices } = read('<table><tr><td>one<br>two</td><td><em>e</em></td></tr></table>');
  assert.deepEqual(blocks, [{ type: 'table', rows: [[[t('one\ntwo')], [{ type: 'em', children: [t('e')] }]]] }]);
  assert.deepEqual(notices, []);
});

test('a table holding a <ul> stays as its words, as before, with a notice naming why', () => {
  const md = 'Intro.\n\n<table>\n<tr><td><ul><li>one</li><li>two</li></ul></td></tr>\n</table>';
  const { blocks, notices } = read(md);
  assert.deepEqual(blocks, [
    { type: 'paragraph', content: [t('Intro.')] },
    { type: 'paragraph', content: [t('one two')] },
  ]);
  assert.deepEqual(notices, [{ code: HTML_TABLE_KEPT_AS_TEXT, path: '/blocks/1', line: 3, lines: 3, why: 'list' }]);
});

test('a nested table, or a block element in a cell, stays as its words with its reason', () => {
  const nested = read('<table><tr><td><table><tr><td>in</td></tr></table></td></tr></table>');
  assert.deepEqual(nested.blocks, [{ type: 'paragraph', content: [t('in')] }]);
  assert.deepEqual(nested.notices.map((n) => n.why), ['nested_table']);
  const para = read('<table><tr><td><p>a</p></td></tr></table>');
  assert.deepEqual(para.blocks, [{ type: 'paragraph', content: [t('a')] }]);
  assert.deepEqual(para.notices.map((n) => n.why), ['block']);
});

test('a table whose spans would spread past 100,000 cells stays as its words, with a notice, within a second', () => {
  const head = `<tr>${'<td colspan="100">h'.repeat(3000)}</tr>`;
  const md = `<table>\n${head}\n${'<tr><td>x\n'.repeat(3000)}</table>`;
  const start = performance.now();
  const { blocks, notices } = readMarkdown(md);
  assert.ok(performance.now() - start < 1000, 'imports within a second');
  assert.ok(blocks.every((b) => b.type !== 'table'));
  assert.deepEqual(notices.map((n) => [n.code, n.why]), [[HTML_TABLE_KEPT_AS_TEXT, 'too_big']]);
});

test('an HTML block that is more than one table reads as before, with no notice', () => {
  const { blocks, notices } = read('<table><tr><td>x</td></tr></table><p>after</p>');
  assert.deepEqual(blocks, [{ type: 'paragraph', content: [t('x after')] }]);
  assert.deepEqual(notices, []);
});
