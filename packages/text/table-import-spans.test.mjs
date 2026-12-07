// A raw HTML table's merged cells, from Markdown or an HTML page, are kept as the table's spans
// (row and col from 0 over the body rows, as the writers read them), the covered cells left empty.
// One in the head row is only spread, and one past the table's last row is cut; both keep the notice.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderPortableDocument } from '@portable-doc/react';
import { validate } from '@portable-doc/validate';
import { HTML_TABLE_SPANS_SPREAD, readHtml, readMarkdown } from './index.js';

const t = (value) => ({ type: 'text', value });
const both = (html) =>
  [readMarkdown(html), readHtml(html)].map((out) => {
    assert.deepEqual(validate({ blocks: out.blocks }), { ok: true }, html);
    return { table: out.blocks[0], codes: out.notices.map((n) => n.code) };
  });
const roundTrip = (html) => {
  for (const read of [readHtml, readMarkdown]) {
    const first = read(html);
    assert.deepEqual(validate({ blocks: first.blocks }), { ok: true }, html);
    const rendered = renderPortableDocument(first.blocks);
    const again = read(rendered);
    assert.deepEqual(validate({ blocks: again.blocks }), { ok: true }, rendered);
    assert.deepEqual(again.blocks, first.blocks, `round-trip mismatch for ${html}`);
    assert.deepEqual(again.notices, [], `unexpected notices after round-trip for ${html}`);
  }
};

const SALES =
  '<table><tr><th>Item</th><th>Q1</th><th>Q2</th></tr><tr><td rowspan="2">Tents</td><td>4</td><td>5</td></tr>' +
  '<tr><td>6</td><td>7</td></tr><tr><td colspan="2">Total</td><td>22</td></tr></table>';

test('a rowspan and a colspan in the body are kept as spans, the cells they cover empty, with no notice', () => {
  for (const { table, codes } of both(SALES)) {
    assert.deepEqual(table, {
      type: 'table',
      head: [[t('Item')], [t('Q1')], [t('Q2')]],
      rows: [
        [[t('Tents')], [t('4')], [t('5')]],
        [[], [t('6')], [t('7')]],
        [[t('Total')], [], [t('22')]],
      ],
      spans: [
        { row: 0, col: 0, rowspan: 2 },
        { row: 2, col: 0, colspan: 2 },
      ],
    });
    assert.deepEqual(codes, []);
  }
});

test('with no head row the first row is body row 0, and a cell both tall and wide keeps both', () => {
  for (const { table, codes } of both('<table><tr><td rowspan="2" colspan="2">big</td><td>a</td></tr><tr><td>b</td></tr></table>')) {
    assert.deepEqual(table.spans, [{ row: 0, col: 0, rowspan: 2, colspan: 2 }]);
    assert.deepEqual(table.rows, [
      [[t('big')], [], [t('a')]],
      [[], [], [t('b')]],
    ]);
    assert.deepEqual(codes, []);
  }
});

test('a colspan in the head row is only spread, with the notice', () => {
  for (const { table, codes } of both('<table><tr><th colspan="2">Both</th></tr><tr><td>a</td><td>b</td></tr></table>')) {
    assert.deepEqual(table, { type: 'table', head: [[t('Both')], []], rows: [[[t('a')], [t('b')]]] });
    assert.deepEqual(codes, [HTML_TABLE_SPANS_SPREAD]);
  }
});

test('a rowspan past the last row is cut at it, with the notice', () => {
  for (const { table, codes } of both('<table><tr><td rowspan="5">tall</td><td>a</td></tr><tr><td>b</td></tr></table>')) {
    assert.deepEqual(table.spans, [{ row: 0, col: 0, rowspan: 2 }]);
    assert.deepEqual(table.rows, [
      [[t('tall')], [t('a')]],
      [[], [t('b')]],
    ]);
    assert.deepEqual(codes, [HTML_TABLE_SPANS_SPREAD]);
  }
});

test('a colspan over a cell a rowspan above still holds is only spread; the rowspan stays a span', () => {
  for (const { table, codes } of both('<table><tr><td>a</td><td rowspan="2">b</td></tr><tr><td colspan="2">c</td></tr></table>')) {
    assert.deepEqual(table.spans, [{ row: 0, col: 1, rowspan: 2 }]);
    assert.deepEqual(codes, [HTML_TABLE_SPANS_SPREAD]);
  }
});

test('a last-row rowspan cut to 1 emits no degenerate 1x1 span, keeps the notice, and round-trips through HTML', () => {
  const cases = [
    '<table><tr><th>H1</th><th>H2</th></tr><tr><td>a</td><td rowspan="5">b</td></tr></table>',
    '<table><tr><td>a</td><td rowspan="3">b</td></tr></table>',
    '<table><tr><td rowspan="101">a</td></tr></table>',
  ];
  for (const html of cases) {
    for (const { table, codes } of both(html)) {
      assert.equal(Object.hasOwn(table, 'spans'), false, html);
      assert.deepEqual(codes, [HTML_TABLE_SPANS_SPREAD], html);
    }
    roundTrip(html);
  }
  const wide = '<table><tr><th>H1</th><th>H2</th><th>H3</th></tr><tr><td>a</td><td rowspan="5" colspan="2">b</td></tr></table>';
  for (const { table, codes } of both(wide)) {
    assert.deepEqual(table.spans, [{ row: 0, col: 1, colspan: 2 }]);
    assert.deepEqual(codes, [HTML_TABLE_SPANS_SPREAD]);
  }
  roundTrip(wide);
});

test('a rejected overlapping span does not poison taken for later valid body spans', () => {
  const html = [
    '<table>',
    '<tr><td>a</td><td rowspan="5" colspan="2">b</td></tr>',
    '<tr><td colspan="2" rowspan="2">x</td></tr>',
    '<tr><td>y</td></tr>',
    '<tr><td colspan="2">CLEAN_SPAN</td></tr>',
    '<tr><td>w0</td><td>w1</td></tr>',
    '</table>',
  ].join('');
  for (const { table, codes } of both(html)) {
    assert.deepEqual(table.spans, [
      { row: 1, col: 0, rowspan: 2, colspan: 2 },
      { row: 3, col: 0, colspan: 2 },
    ]);
    assert.deepEqual(codes, [HTML_TABLE_SPANS_SPREAD]);
  }
  roundTrip(html);
});

test('an unemitted head-row rowspan does not poison taken for a valid body span underneath it', () => {
  for (const html of [
    '<table><tr><th>H1</th><th rowspan="2">H2</th></tr><tr><td colspan="2">wide</td></tr></table>',
    '<table><thead><tr><th>H1</th><th rowspan="2">H2</th></tr></thead><tbody><tr><td colspan="2">wide</td></tr></tbody></table>',
  ]) {
    for (const { table, codes } of both(html)) {
      assert.deepEqual(table.spans, [{ row: 0, col: 0, colspan: 2 }]);
      assert.deepEqual(codes, [HTML_TABLE_SPANS_SPREAD]);
    }
    roundTrip(html);
  }
});

test('a row fully covered by a rowspan (empty <tr></tr>) is preserved and round-trips through HTML and Markdown', () => {
  const oneCol = '<table><thead><tr><th>H</th></tr></thead><tbody><tr><td rowspan="2">tall</td></tr><tr></tr><tr><td>after</td></tr></tbody></table>';
  for (const { table, codes } of both(oneCol)) {
    assert.deepEqual(table, {
      type: 'table',
      head: [[t('H')]],
      rows: [[[t('tall')]], [[]], [[t('after')]]],
      spans: [{ row: 0, col: 0, rowspan: 2 }],
    });
    assert.deepEqual(codes, []);
  }
  roundTrip(oneCol);

  const fullWidth = '<table><tr><td rowspan="2" colspan="2">all</td></tr><tr></tr><tr><td>x</td><td>y</td></tr></table>';
  for (const { table, codes } of both(fullWidth)) {
    assert.deepEqual(table, {
      type: 'table',
      rows: [
        [[t('all')], []],
        [[], []],
        [[t('x')], [t('y')]],
      ],
      spans: [{ row: 0, col: 0, rowspan: 2, colspan: 2 }],
    });
    assert.deepEqual(codes, []);
  }
  roundTrip(fullWidth);

  // Uncovered empty <tr> rows before or after are ignored without faking a head row.
  const extraEmpty = '<table><tr></tr><tr><td rowspan="2">tall</td></tr><tr></tr><tr></tr><tr><td>after</td></tr></table>';
  for (const { table, codes } of both(extraEmpty)) {
    assert.deepEqual(table, {
      type: 'table',
      rows: [[[t('tall')]], [[]], [[t('after')]]],
      spans: [{ row: 0, col: 0, rowspan: 2 }],
    });
    assert.deepEqual(codes, []);
  }
  roundTrip(extraEmpty);
});

test('a rowspan is confined to its row group (tbody/tbody, thead/tbody, tbody/tfoot) and notices when clamped', () => {
  const twoBodies = '<table><tbody><tr><td rowspan="2">a</td><td>b</td></tr></tbody><tbody><tr><td>c</td><td>d</td></tr></tbody></table>';
  for (const { table, codes } of both(twoBodies)) {
    assert.deepEqual(table, {
      type: 'table',
      rows: [
        [[t('a')], [t('b')]],
        [[t('c')], [t('d')]],
      ],
    });
    assert.deepEqual(codes, [HTML_TABLE_SPANS_SPREAD]);
  }
  roundTrip(twoBodies);

  const multiRowBody = '<table><tbody><tr><td rowspan="4">a</td><td>b</td></tr><tr><td>c</td></tr></tbody><tbody><tr><td>d</td><td>e</td></tr></tbody></table>';
  for (const { table, codes } of both(multiRowBody)) {
    assert.deepEqual(table, {
      type: 'table',
      rows: [
        [[t('a')], [t('b')]],
        [[], [t('c')]],
        [[t('d')], [t('e')]],
      ],
      spans: [{ row: 0, col: 0, rowspan: 2 }],
    });
    assert.deepEqual(codes, [HTML_TABLE_SPANS_SPREAD]);
  }
  roundTrip(multiRowBody);

  const headToBody = '<table><thead><tr><th>H1</th><th rowspan="2">H2</th></tr></thead><tbody><tr><td>a</td><td>b</td></tr></tbody></table>';
  for (const { table, codes } of both(headToBody)) {
    assert.deepEqual(table, {
      type: 'table',
      head: [[t('H1')], [t('H2')]],
      rows: [[[t('a')], [t('b')]]],
    });
    assert.deepEqual(codes, [HTML_TABLE_SPANS_SPREAD]);
  }
  roundTrip(headToBody);

  const bodyToFoot = '<table><thead><tr><th>Item</th><th>Val</th></tr></thead><tbody><tr><td rowspan="2">a</td><td>1</td></tr></tbody><tfoot><tr><td>Total</td><td>1</td></tr></tfoot></table>';
  for (const { table, codes } of both(bodyToFoot)) {
    assert.deepEqual(table, {
      type: 'table',
      head: [[t('Item')], [t('Val')]],
      rows: [
        [[t('a')], [t('1')]],
        [[t('Total')], [t('1')]],
      ],
    });
    assert.deepEqual(codes, [HTML_TABLE_SPANS_SPREAD]);
  }
  roundTrip(bodyToFoot);
});

test('valid body spans round-trip through renderPortableDocument for HTML and Markdown', () => {
  roundTrip(SALES);
});
