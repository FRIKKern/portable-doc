// A note's raw HTML <table> imports as a table block: its head row, its cells' links and marks, a
// column's align, and body spans kept as the table's spans; one holding a list or a table stays as its words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { growthOver } from '../../scripts/lib/growth-ratio.mjs';
import { threadMicros } from '../../scripts/lib/thread-cpu.mjs';
import { HTML_TABLE_KEPT_AS_TEXT, HTML_TABLE_SPANS_SPREAD, fromMarkdown, readHtml, readMarkdown, toMarkdown } from './index.js';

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
      spans: [{ row: 1, col: 0, colspan: 2 }],
    },
  ]);
  assert.deepEqual(notices, []);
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

test('thead comes first and tfoot last, a style text-align sets its column, and a rowspan is kept as a span', () => {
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
      spans: [{ row: 0, col: 0, rowspan: 2 }],
    },
  ]);
  assert.deepEqual(notices, []);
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

test("a cell's Markdown stays its words, and an address in angle brackets is a tag there, as a browser reads it", () => {
  const { blocks, notices } = read('<table><tr><td>See <https://e.x/docs> or <me@e.x> *now* [d](e) `c`</td></tr></table>');
  assert.deepEqual(blocks, [{ type: 'table', rows: [[[t('See  or  *now* [d](e) `c`')]]] }]);
  assert.deepEqual(notices, []);
});

test('a tag markdown-it would show as text, or read with a space a browser does not see, shows nothing; its contents show', () => {
  const { blocks } = read('<table><tr><td><b x"y>bold</b> and <span\u00a0title=x>a</span> <a href=u>link</a> <b:x>c</b:x></td></tr></table>');
  assert.deepEqual(blocks, [{ type: 'table', rows: [[[t('bold and a link c')]]] }]);
});

test('a bogus comment, CDATA and </ x> show nothing, but CDATA in an <svg> shows its words', () => {
  const { blocks } = read('<table><tr><td><![CDATA[gone]]> <?pi?> </ x> </> kept <svg><![CDATA[shown]]></svg></td></tr></table>');
  assert.deepEqual(blocks, [{ type: 'table', rows: [[[t('kept shown')]]] }]);
});

test('a tag ends at its first > outside a quoted value, as in a browser, even past a cell close', () => {
  const { blocks } = read('<table><tr><td>one <wx two</td><td>three</td><td title="a>b">four</td></tr></table>');
  assert.deepEqual(blocks, [{ type: 'table', rows: [[[t('one')], [t('three')], [t('four')]]] }]);
});

test('a comment, tag or quoted value left open in a cell ends the table there: a browser hides the rest', () => {
  for (const open of ['<!-- note', '<b title="x', "<b title='x"]) {
    const { blocks, notices } = read(`<table><tr><td>a ${open}</td><td>b</td></tr></table>`);
    assert.deepEqual(blocks, [{ type: 'table', rows: [[[t('a')]]] }], open);
    assert.deepEqual(notices, [], open);
  }
  // A bogus comment ends at the first '>', the cell close's: the next cell shows.
  for (const bogus of ['<!x', '<?x', '</ x']) {
    assert.deepEqual(read(`<table><tr><td>a ${bogus}</td><td>b</td></tr></table>`).blocks, [{ type: 'table', rows: [[[t('a')], [t('b')]]] }], bogus);
  }
  // A cell's own tag left open: the cells before it are the table.
  assert.deepEqual(read('<table><tr><td>a</td><td title="x>b</td></tr></table>').blocks, [{ type: 'table', rows: [[[t('a')]]] }]);
  // Open past the table's close: no table.
  assert.deepEqual(read('<table><tr><td>a</td></tr></table><!-- x</table>').blocks, [{ type: 'paragraph', content: [t('a')] }]);
});

test('a table after a block that leaves a tag or quote open is read from inside it; one after a closed comment as a browser reads it', () => {
  // A browser reads it from inside the tag left open (raw-text-blocks.js): the quote never closes, so nothing shows.
  assert.deepEqual(read("<div title='x>\n\n<table><tr><td>a <https://e.x/b> *c*</td></tr></table>").blocks, []);
  // The tag takes in <table>: the cells after the close are words, with no table.
  assert.deepEqual(read("<div title='x>\n\n<table><tr><td title='y'>a</td><td>b</td></tr></table>").blocks, [{ type: 'paragraph', content: [t('a b')] }]);
  assert.deepEqual(read('<div title=x\n\n<table><tr><td>a</td><td>b</td></tr></table>').blocks, [{ type: 'paragraph', content: [t('a b')] }]);
  // A comment across blocks is the cross-block pass's: the table past its close is read as a browser reads it.
  const after = read('<!-- open\n\n<table><tr><td>a</td></tr></table>\n\n-->\n\n<table><tr><td><https://e.x/b> c</td></tr></table>');
  assert.deepEqual(after.blocks, [{ type: 'table', rows: [[[t('c')]]] }]);
});

test('a Markdown pipe table still reads its cells as Markdown', () => {
  const { blocks } = read('| a | b |\n| - | - |\n| *x* | <https://e.x/y> |');
  assert.deepEqual(blocks[0].rows, [[[{ type: 'em', children: [t('x')] }], [{ type: 'link', href: 'https://e.x/y', children: [t('https://e.x/y')] }]]]);
});

test('reading a table is linear: 4x the cells, malformed tags and comments cost under 6x the CPU', () => {
  const cells = (n) => `<table>\n${'<tr><td>See <https://e.x/a> *b* <b title="c>d">e</b> <!-- f --> <![CDATA[g]]> <h i"j>k</td></tr>\n'.repeat(n)}</table>`;
  const measure = (n) => {
    const md = cells(n);
    return threadMicros(() => {
      for (let k = 0; k < 3; k++) readMarkdown(md);
    });
  };
  measure(1000);
  // Linear is 4x; quadratic would be 16x. growthOver reads it from paired runs (decision 0020).
  const ratio = growthOver(6, measure, 2000, 8000);
  assert.ok(ratio < 6, `4x the input cost ${ratio.toFixed(2)}x`);
});

test('a table whose spans would spread past 100,000 cells stays as its words, with a notice, within a second of CPU', () => {
  const head = `<tr>${'<td colspan="100">h'.repeat(3000)}</tr>`;
  const md = `<table>\n${head}\n${'<tr><td>x\n'.repeat(3000)}</table>`;
  const { blocks, notices } = underBudget(1000, () => readMarkdown(md));
  assert.ok(blocks.every((b) => b.type !== 'table'));
  assert.deepEqual(notices.map((n) => [n.code, n.why]), [[HTML_TABLE_KEPT_AS_TEXT, 'too_big']]);
});

test('an HTML block that is more than one table reads as before, with no notice', () => {
  const { blocks, notices } = read('<table><tr><td>x</td></tr></table><p>after</p>');
  assert.deepEqual(blocks, [{ type: 'paragraph', content: [t('x after')] }]);
  assert.deepEqual(notices, []);
});

test('rowspan="0" spans to the end of its row group in both HTML and Markdown, keeps covered empty rows, and respects MAX_SPAN', () => {
  const both = (html) =>
    [readHtml(html), readMarkdown(html)].map((out) => {
      assert.deepEqual(validate({ blocks: out.blocks }), { ok: true }, html);
      return out;
    });

  for (const out of both('<table><tbody><tr><td rowspan="0">A</td><td>B</td></tr><tr><td>C</td></tr></tbody></table>')) {
    assert.deepEqual(out.blocks, [
      {
        type: 'table',
        rows: [
          [[t('A')], [t('B')]],
          [[], [t('C')]],
        ],
        spans: [{ row: 0, col: 0, rowspan: 2 }],
      },
    ]);
    assert.deepEqual(out.notices, []);
  }

  for (const out of both('<table><tbody><tr><td rowspan="0">A</td></tr><tr></tr></tbody></table>')) {
    assert.deepEqual(out.blocks, [
      {
        type: 'table',
        rows: [[[t('A')]], [[]]],
        spans: [{ row: 0, col: 0, rowspan: 2 }],
      },
    ]);
    assert.deepEqual(out.notices, []);
  }

  for (const out of both('<table><tbody><tr><td rowspan="0">A</td><td>B</td></tr><tr><td>C</td></tr></tbody><tbody><tr><td>D</td><td>E</td></tr></tbody></table>')) {
    assert.deepEqual(out.blocks, [
      {
        type: 'table',
        rows: [
          [[t('A')], [t('B')]],
          [[], [t('C')]],
          [[t('D')], [t('E')]],
        ],
        spans: [{ row: 0, col: 0, rowspan: 2 }],
      },
    ]);
    assert.deepEqual(out.notices, []);
  }

  for (const out of both('<table><tbody><tr><td rowspan="0">A</td><td>B</td></tr></tbody><tbody><tr><td>C</td><td>D</td></tr></tbody></table>')) {
    assert.deepEqual(out.blocks, [
      {
        type: 'table',
        rows: [
          [[t('A')], [t('B')]],
          [[t('C')], [t('D')]],
        ],
      },
    ]);
    assert.deepEqual(out.notices, []);
  }

  // colspan="0" stays 1 (HTML Standard: only rowspan="0" spans to end of row group).
  for (const out of both('<table><tr><td colspan="0">A</td><td>B</td></tr></table>')) {
    assert.deepEqual(out.blocks, [{ type: 'table', rows: [[[t('A')], [t('B')]]] }]);
    assert.deepEqual(out.notices, []);
  }

  // A row group taller than MAX_SPAN (100) clamps rowspan="0" at 100 with a notice.
  const tall = `<table><tbody><tr><td rowspan="0">A</td><td>0</td></tr>${'<tr><td>x</td></tr>'.repeat(102)}</tbody></table>`;
  for (const out of both(tall)) {
    assert.equal(out.blocks[0].rows.length, 103);
    assert.deepEqual(out.blocks[0].spans, [{ row: 0, col: 0, rowspan: 100 }]);
    assert.deepEqual(out.notices.map((n) => n.code), [HTML_TABLE_SPANS_SPREAD]);
  }

  // Clipping rowspan="0" over 100 empty <tr></tr> rows keeps the 100-row cap AND notices the dropped row.
  const clippedEmpty = `<table><tbody><tr><td rowspan="0">A</td></tr>${'<tr></tr>'.repeat(100)}</tbody></table>`;
  for (const out of both(clippedEmpty)) {
    assert.equal(out.blocks[0].rows.length, 100);
    assert.deepEqual(out.blocks[0].spans, [{ row: 0, col: 0, rowspan: 100 }]);
    assert.deepEqual(out.notices.map((n) => n.code), [HTML_TABLE_SPANS_SPREAD]);
  }

  // Exactly 99 empty <tr></tr> rows after rowspan="0" (100 rows total) fits within MAX_SPAN with no notice.
  const exactEmpty = `<table><tbody><tr><td rowspan="0">A</td></tr>${'<tr></tr>'.repeat(99)}</tbody></table>`;
  for (const out of both(exactEmpty)) {
    assert.equal(out.blocks[0].rows.length, 100);
    assert.deepEqual(out.blocks[0].spans, [{ row: 0, col: 0, rowspan: 100 }]);
    assert.deepEqual(out.notices, []);
  }
});

test('HTML character references in rowspan and colspan attributes decode before span parsing', () => {
  const html = [
    '<table><tbody>',
    '<tr><td rowspan="&#50;">A</td><td colspan="&#x32;">B</td></tr>',
    '<tr><td>C</td><td rowspan="&#48;">D</td></tr>',
    '<tr><td colspan="&Tab;2">E</td></tr>',
    '</tbody></table>',
  ].join('');
  for (const out of [readHtml(html), readMarkdown(html)]) {
    assert.deepEqual(validate({ blocks: out.blocks }), { ok: true });
    assert.deepEqual(out.blocks, [
      {
        type: 'table',
        rows: [
          [[t('A')], [t('B')], []],
          [[], [t('C')], [t('D')]],
          [[t('E')], [], []],
        ],
        spans: [
          { row: 0, col: 0, rowspan: 2 },
          { row: 0, col: 1, colspan: 2 },
          { row: 1, col: 2, rowspan: 2 },
          { row: 2, col: 0, colspan: 2 },
        ],
      },
    ]);
    assert.deepEqual(out.notices, []);
  }

  // Unterminated numeric references (without ';') and 32+ leading zeros decode in a single pass.
  const zeros32 = '0'.repeat(32);
  const edgeRefs = [
    '<table><tbody>',
    `<tr><td rowspan="&#50" colspan="&#x32">A</td><td>B</td></tr>`,
    `<tr><td rowspan="&#${zeros32}50;">C</td></tr>`,
    '<tr><td colspan="&#x0000000000000000000000000000000032;">D</td></tr>',
    '</tbody></table>',
  ].join('');
  for (const out of [readHtml(edgeRefs), readMarkdown(edgeRefs)]) {
    assert.deepEqual(validate({ blocks: out.blocks }), { ok: true });
    assert.deepEqual(out.blocks, [
      {
        type: 'table',
        rows: [
          [[t('A')], [], [t('B')]],
          [[], [], [t('C')]],
          [[t('D')], [], []],
        ],
        spans: [
          { row: 0, col: 0, rowspan: 2, colspan: 2 },
          { row: 1, col: 2, rowspan: 2 },
          { row: 2, col: 0, colspan: 2 },
        ],
      },
    ]);
    assert.deepEqual(out.notices, []);
  }

  // Double-encoded entities do not double-decode.
  for (const out of [readHtml('<table><tr><td colspan="&amp;#50;">A</td><td>B</td></tr></table>'), readMarkdown('<table><tr><td colspan="&amp;#50;">A</td><td>B</td></tr></table>')]) {
    assert.deepEqual(validate({ blocks: out.blocks }), { ok: true });
    assert.deepEqual(out.blocks, [{ type: 'table', rows: [[[t('A')], [t('B')]]] }]);
    assert.deepEqual(out.notices, []);
  }
});

// The week-50 fuzz batch's census (fixed seeds, 600,000 inputs) found two inputs where this file's
// reading loses words main showed; in each it also ends leaks main has. Reduced, and pinned exactly:
// - an <img> after an <svg> in a table: the cells show no alt past it (htmlTable's opensUnlikeBody,
//   as for any table a cell of which opens one); main kept this table, its quote left open, as text.
// - a table kept as text, its quote left open, past a <template> as written: its HTML block is not
//   known to start in plain HTML, so it reads as main read such a block, a comment on to its -->
//   where a browser ends it at --!>; main read it as cells.
const tableCensusLosses = new Map([
  ['<table><td colspan="2"><svg><img src="i.png" alt="w0x"><b title="w1x_<details></table>', ['w0x']],
  ["<template></template>\n<table><td colspan=\"2\"><!-- w0x --!>w1x</script><b title='w2x<!---></table>", ['w1x']],
  ["<template></template>\n<table><td colspan=\"2\"><!-- w0x --!>~~w1x~~</td>*<b title='w2x<!---></table>", ['w1x']],
]);

test('the table losses the week-50 census found stay pinned, and leak nothing', async () => {
  const { default: MarkdownIt } = await import('markdown-it');
  const { parseFragment } = await import('parse5');
  const browser = new MarkdownIt({ html: true });
  const shown = (node) => node.nodeName === '#text' ? node.value : node.tagName === 'script' || node.tagName === 'style' ? ''
    : node.tagName === 'img' ? node.attrs.find((a) => a.name === 'alt')?.value ?? '' : (node.childNodes ?? []).map(shown).join(' ');
  const words = (text) => [...new Set(text.match(/w[0-9]+x/g) ?? [])].sort();
  for (const [source, expected] of tableCensusLosses) {
    const visible = words(shown(parseFragment(browser.render(source))));
    const imported = words(JSON.stringify(fromMarkdown(source)));
    assert.deepEqual(visible.filter((word) => !imported.includes(word)), expected, source);
    assert.deepEqual(imported.filter((word) => !visible.includes(word)), [], source);
  }
});
