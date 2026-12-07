import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { toDocx } from './docx.js';
import { readDocx } from './docx-import.js';
import { renderHtml, stylesheet } from './shared.js';
import { unzip, zip } from './zip.js';

// Word merges a cell across columns with w:gridSpan and down rows with w:vMerge (restart, then continue below).
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const text = (value) => ({ type: 'text', value });
const tc = (words, props = '') => `<w:tc>${props ? `<w:tcPr>${props}</w:tcPr>` : ''}<w:p>${words ? `<w:r><w:t>${words}</w:t></w:r>` : ''}</w:p></w:tc>`;
const tr = (cells, head) => `<w:tr>${head ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.join('')}</w:tr>`;
const span = (n) => `<w:gridSpan w:val="${n}"/>`;
const restart = '<w:vMerge w:val="restart"/>';
const grid = (n) => `<w:tblGrid>${'<w:gridCol w:w="2400"/>'.repeat(n)}</w:tblGrid>`;
const sdt = (inner) => `<w:sdt><w:sdtPr/><w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
const read = (rows) => readDocx(zip([{ name: 'word/document.xml', data: `<?xml version="1.0"?><w:document ${W}><w:body><w:tbl>${rows.join('')}</w:tbl><w:sectPr/></w:body></w:document>` }]));
const documentXml = (doc) => unzip(toDocx(doc, { files: false }).data).find((e) => e.name === 'word/document.xml').data.toString('utf8');
const roundTrip = (doc) => readDocx(toDocx(doc, { files: false }).data).doc.blocks[0];

test('Word import: a gridSpan cell and a vMerge down three rows are the table\'s spans over body rows, the header row not counted', () => {
  const { doc, notices } = read([
    tr([tc('A'), tc('B'), tc('C')], true),
    tr([tc('Wide', span(2)), tc('Tall', restart)]),
    tr([tc('x'), tc('y'), tc('', '<w:vMerge/>')]),
    tr([tc('p'), tc('q'), tc('', '<w:vMerge w:val="continue"/>')]),
    tr([tc('s'), tc('t'), tc('u')]),
  ]);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks[0], {
    type: 'table',
    head: [[text('A')], [text('B')], [text('C')]],
    rows: [
      [[text('Wide')], [], [text('Tall')]],
      [[text('x')], [text('y')], []],
      [[text('p')], [text('q')], []],
      [[text('s')], [text('t')], [text('u')]],
    ],
    spans: [
      { row: 0, col: 0, colspan: 2 },
      { row: 0, col: 2, rowspan: 3 },
    ],
  });
  // The Word writer merges the same cells back, and reading that file gives the same spans.
  const xml = documentXml(doc);
  assert.match(xml, /<w:gridSpan w:val="2"\/>/);
  assert.equal(xml.match(/<w:vMerge w:val="restart"\/>/g)?.length, 1);
  assert.equal(xml.match(/<w:vMerge\/>/g)?.length, 2);
  assert.deepEqual(read([xml.slice(xml.indexOf('<w:tr>'), xml.lastIndexOf('</w:tr>') + 7)]).doc.blocks[0].spans, doc.blocks[0].spans);
});

const readWithContinuationText = () => read([
  tr([tc('Top', span(2) + restart), tc('One')]),
  tr([tc('First', span(2) + '<w:vMerge/>'), tc('Two')]),
  tr([tc('Middle', '<w:vMerge/>'), tc('Last', '<w:vMerge w:val="continue"/>'), tc('Three')]),
  tr([tc('', span(2) + '<w:vMerge/>'), tc('Four')]),
]);

test('Word import: vMerge moves continuation text into the spanning cell in row and column order', () => {
  const { doc, notices } = readWithContinuationText();
  assert.deepEqual(notices, []);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks[0].spans, [{ row: 0, col: 0, rowspan: 4, colspan: 2 }]);
  assert.deepEqual(doc.blocks[0].rows, [
    [[text('Top'), text('\n'), text('First'), text('\n'), text('Middle'), text('\n'), text('Last')], [], [text('One')]],
    [[], [], [text('Two')]],
    [[], [], [text('Three')]],
    [[], [], [text('Four')]],
  ]);
});

test('Word import: vMerge continuation text renders inside the cell with rowspan', async () => {
  const { doc } = readWithContinuationText();
  const { html, missing } = await renderHtml(doc);
  assert.ok(html, missing);
  assert.match(html, /<td[^>]* colspan="2" rowspan="4"><span>Top<\/span><span>\n<\/span><span>First<\/span><span>\n<\/span><span>Middle<\/span><span>\n<\/span><span>Last<\/span><\/td>/);
  assert.match(html, /<tr><td[^>]*><span>Three<\/span><\/td><\/tr>/);
});

test('Word import: vMerge continuation text survives DOCX export and reimport', () => {
  const { doc } = readWithContinuationText();
  const result = readDocx(toDocx(doc, { files: false }).data);
  assert.deepEqual(result.notices, []);
  assert.equal(validate(result.doc).ok, true);
  assert.deepEqual(result.doc.blocks[0].spans, [{ row: 0, col: 0, rowspan: 4, colspan: 2 }]);
  assert.deepEqual(result.doc.blocks[0].rows, [
    [[text('Top\nFirst\nMiddle\nLast')], [], [text('One')]],
    [[], [], [text('Two')]],
    [[], [], [text('Three')]],
    [[], [], [text('Four')]],
  ]);
});

test('Word import: a cell merged both ways is one span; with no header row the first row is row 0; no merge, no spans', () => {
  const both = read([
    tr([tc('a'), tc('Big', span(2) + restart)]),
    tr([tc('b'), tc('', span(2) + '<w:vMerge/>')]),
    tr([tc('c'), tc('d'), tc('e')]),
  ]).doc.blocks[0];
  assert.equal(both.head, undefined);
  assert.deepEqual(both.rows[1], [[text('b')], [], []]);
  assert.deepEqual(both.spans, [{ row: 0, col: 1, rowspan: 2, colspan: 2 }]);
  const xml = documentXml({ blocks: [both] });
  assert.equal(xml.match(/<w:gridSpan w:val="2"\/>/g)?.length, 2);
  assert.match(xml, /<w:gridSpan w:val="2"\/><w:vMerge w:val="restart"\/>/);
  assert.match(xml, /<w:gridSpan w:val="2"\/><w:vMerge\/>/);
  // A restart with nothing below it, and a stray continue, merge nothing.
  const plain = read([tr([tc('a', restart), tc('b')]), tr([tc('c'), tc('', '<w:vMerge/>')])]).doc.blocks[0];
  assert.equal('spans' in plain, false);
  // gridSpan stays capped at 64 columns.
  assert.deepEqual(read([tr([tc('x', span(1000))])]).doc.blocks[0].spans, [{ row: 0, col: 0, colspan: 64 }]);
});

test('Word import: malformed w:gridSpan values default to 1 while optional leading + parses as positive decimal', () => {
  for (const bad of ['1.5', '2.7', '0x10', '1e309', '1e2', 'Infinity', '-2', '0', '+0', '+', 'abc', '']) {
    const { doc } = read([tr([tc('A', span(bad)), tc('B')])]);
    const tbl = doc.blocks[0];
    assert.equal(validate(doc).ok, true, `validate failed for gridSpan=${bad}`);
    assert.equal('spans' in tbl, false, `unexpected spans for gridSpan=${bad}`);
    assert.deepEqual(tbl.rows, [[[text('A')], [text('B')]]], `unexpected padding for gridSpan=${bad}`);
    assert.deepEqual(roundTrip(doc), tbl, `round-trip mismatch for gridSpan=${bad}`);
  }
  for (const good of [' 2 ', '+2', ' +2 ']) {
    const parsed = read([tr([tc('Wide', span(good)), tc('C')]), tr([tc('x'), tc('y'), tc('z')])]).doc;
    assert.equal(validate(parsed).ok, true, `validate failed for gridSpan=${good}`);
    assert.deepEqual(parsed.blocks[0].rows[0], [[text('Wide')], [], [text('C')]]);
    assert.deepEqual(parsed.blocks[0].spans, [{ row: 0, col: 0, colspan: 2 }]);
    assert.deepEqual(roundTrip(parsed).spans, [{ row: 0, col: 0, colspan: 2 }]);
  }

  const huge = read([tr([tc('Big', span('9'.repeat(400)))])]).doc;
  assert.equal(validate(huge).ok, true);
  assert.deepEqual(huge.blocks[0].spans, [{ row: 0, col: 0, colspan: 64 }]);
});

test('Word import: vMerge continues only when continue cell(s) match the restart column width exactly', () => {
  // Narrower continue (gridSpan=1 under gridSpan=2 restart) must not cover the sibling cell B.
  const narrow = read([
    tr([tc('Big', span(2) + restart), tc('R0C2')]),
    tr([tc('Partial', '<w:vMerge/>'), tc('B'), tc('R1C2')]),
  ]).doc;
  assert.equal(validate(narrow).ok, true);
  assert.deepEqual(narrow.blocks[0].spans, [{ row: 0, col: 0, colspan: 2 }]);
  assert.deepEqual(narrow.blocks[0].rows[1], [[text('Partial')], [text('B')], [text('R1C2')]]);
  assert.deepEqual(roundTrip(narrow), narrow.blocks[0]);

  // Narrower continue followed by gridSpan=2 cell must not emit overlapping spans.
  const overlap = read([
    tr([tc('Big', span(2) + restart), tc('R0C2')]),
    tr([tc('', '<w:vMerge/>'), tc('B', span(2))]),
  ]).doc;
  assert.equal(validate(overlap).ok, true);
  assert.deepEqual(overlap.blocks[0].spans, [
    { row: 0, col: 0, colspan: 2 },
    { row: 1, col: 1, colspan: 2 },
  ]);
  assert.deepEqual(roundTrip(overlap), overlap.blocks[0]);

  // Wider continue (gridSpan=2 under gridSpan=1 restart) does not extend the restart and keeps its horizontal colspan.
  const wider = read([
    tr([tc('A', restart), tc('B')]),
    tr([tc('X', span(2) + '<w:vMerge/>')]),
  ]).doc;
  assert.equal(validate(wider).ok, true);
  assert.deepEqual(wider.blocks[0].spans, [{ row: 1, col: 0, colspan: 2 }]);
  assert.deepEqual(roundTrip(wider), wider.blocks[0]);

  // Adjacent continue cells partitioning [col, col + colspan) exactly are all absorbed without emitting overlapping spans.
  const split = read([
    tr([tc('Wide', span(3) + restart)]),
    tr([tc('', span(2) + '<w:vMerge/>'), tc('', '<w:vMerge/>')]),
  ]).doc;
  assert.equal(validate(split).ok, true);
  assert.deepEqual(split.blocks[0].spans, [{ row: 0, col: 0, rowspan: 2, colspan: 3 }]);
  assert.deepEqual(roundTrip(split), split.blocks[0]);
});

test('Word import: stray unabsorbed vMerge continue cells preserve their horizontal gridSpan', () => {
  const stray = read([
    tr([tc('A'), tc('B'), tc('C')]),
    tr([tc('X', span(2) + '<w:vMerge/>'), tc('Y')]),
  ]).doc;
  assert.equal(validate(stray).ok, true);
  assert.deepEqual(stray.blocks[0].rows[1], [[text('X')], [], [text('Y')]]);
  assert.deepEqual(stray.blocks[0].spans, [{ row: 1, col: 0, colspan: 2 }]);
  assert.deepEqual(roundTrip(stray), stray.blocks[0]);

  // A continue below a header row's restart has no body restart above it and keeps its horizontal colspan.
  const afterHead = read([
    tr([tc('H1', span(2) + restart), tc('H2')], true),
    tr([tc('X', span(2) + '<w:vMerge/>'), tc('Y')]),
  ]).doc;
  assert.equal(validate(afterHead).ok, true);
  assert.deepEqual(afterHead.blocks[0].spans, [{ row: 0, col: 0, colspan: 2 }]);
  const afterHeadRt = roundTrip(afterHead);
  assert.deepEqual(afterHeadRt.rows, afterHead.blocks[0].rows);
  assert.deepEqual(afterHeadRt.spans, afterHead.blocks[0].spans);
});

test('Word import: w:vMerge with non-continue val (such as none) does not continue a vertical merge', () => {
  const none = read([
    tr([tc('Top', restart), tc('R0C1')]),
    tr([tc('Below', '<w:vMerge w:val="none"/>'), tc('R1C1')]),
    tr([tc('Third', '<w:vMerge w:val=""/>'), tc('R2C1')]),
  ]).doc;
  assert.equal(validate(none).ok, true);
  assert.equal('spans' in none.blocks[0], false);
  assert.deepEqual(roundTrip(none), none.blocks[0]);

  // A w:vMerge val="none" cell with gridSpan > 1 still emits its horizontal colspan.
  const noneWide = read([
    tr([tc('Top', restart), tc('R0C1')]),
    tr([tc('Wide', span(2) + '<w:vMerge w:val="none"/>')]),
  ]).doc;
  assert.equal(validate(noneWide).ok, true);
  assert.deepEqual(noneWide.blocks[0].spans, [{ row: 1, col: 0, colspan: 2 }]);
  assert.deepEqual(roundTrip(noneWide), noneWide.blocks[0]);
});

test('Word import: malformed gridSpan, mismatched vMerge, stray continue, and vMerge="none" render cleanly in @portable-doc/react', async () => {
  assert.ok(stylesheet(), '@portable-doc/react is not built. Run npm run react:build first.');
  // 1. Malformed gridSpan renders no colspan and keeps all cell text.
  const frac = read([tr([tc('A', span('1.5')), tc('B')])]).doc;
  const fracHtml = (await renderHtml(frac)).html;
  assert.doesNotMatch(fracHtml, /colspan=/);
  assert.match(fracHtml, /<td[^>]*><span>A<\/span><\/td><td[^>]*><span>B<\/span><\/td>/);

  // 2a. Mismatched narrower continue keeps sibling cell B visible.
  const narrow = read([
    tr([tc('Big', span(2) + restart), tc('R0C2')]),
    tr([tc('', '<w:vMerge/>'), tc('B'), tc('R1C2')]),
  ]).doc;
  const narrowHtml = (await renderHtml(narrow)).html;
  assert.match(narrowHtml, /colspan="2"[^>]*><span>Big<\/span><\/td>/);
  assert.doesNotMatch(narrowHtml, /rowspan=/);
  assert.match(narrowHtml, /<span>B<\/span><\/td>/);
  assert.match(narrowHtml, /<span>R1C2<\/span><\/td>/);

  // 2b. Mismatched narrower continue + sibling gridSpan=2 renders both spans without an empty row.
  const overlap = read([
    tr([tc('Big', span(2) + restart), tc('R0C2')]),
    tr([tc('', '<w:vMerge/>'), tc('B', span(2))]),
  ]).doc;
  const overlapHtml = (await renderHtml(overlap)).html;
  assert.doesNotMatch(overlapHtml, /<tr><\/tr>/);
  assert.match(overlapHtml, /colspan="2"[^>]*><span>Big<\/span><\/td>/);
  assert.match(overlapHtml, /colspan="2"[^>]*><span>B<\/span><\/td>/);

  // 2c. Split continues covering exact width render one combined span without overlap.
  const split = read([
    tr([tc('Wide', span(3) + restart)]),
    tr([tc('', span(2) + '<w:vMerge/>'), tc('', '<w:vMerge/>')]),
  ]).doc;
  const splitHtml = (await renderHtml(split)).html;
  assert.match(splitHtml, /colspan="3" rowspan="2"[^>]*><span>Wide<\/span><\/td>/);

  // 3. Stray continue with gridSpan=2 renders colspan="2" with no stray empty cell after X.
  const stray = read([
    tr([tc('A'), tc('B'), tc('C')]),
    tr([tc('X', span(2) + '<w:vMerge/>'), tc('Y')]),
  ]).doc;
  const strayHtml = (await renderHtml(stray)).html;
  assert.match(strayHtml, /colspan="2"[^>]*><span>X<\/span><\/td><td[^>]*><span>Y<\/span><\/td>/);

  // 4. w:vMerge val="none" renders no rowspan and keeps Below visible.
  const none = read([
    tr([tc('Top', restart), tc('R0C1')]),
    tr([tc('Below', '<w:vMerge w:val="none"/>'), tc('R1C1')]),
  ]).doc;
  const noneHtml = (await renderHtml(none)).html;
  assert.doesNotMatch(noneHtml, /rowspan=/);
  assert.match(noneHtml, /<span>Top<\/span><\/td>/);
  assert.match(noneHtml, /<span>Below<\/span><\/td>/);

  // 5. w:gridBefore offsets vMerge to the true column and keeps trailing cells aligned.
  const offset = read([
    tr([tc('A', restart), tc('B', restart), tc('C')]),
    `<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr>${tc('', '<w:vMerge/>')}${tc('D')}</w:tr>`,
  ]).doc;
  const offsetHtml = (await renderHtml(offset)).html;
  assert.match(offsetHtml, /<td class="bp-table__td"><span>A<\/span><\/td><td class="bp-table__td" rowspan="2"><span>B<\/span><\/td><td class="bp-table__td"><span>C<\/span><\/td>/);
  assert.match(offsetHtml, /<tr><td class="bp-table__td"><\/td><td class="bp-table__td"><span>D<\/span><\/td><\/tr>/);

  // 6. Leading + gridSpan renders colspan="2".
  const plus = read([tr([tc('Plus', span('+2')), tc('End')])]).doc;
  const plusHtml = (await renderHtml(plus)).html;
  assert.match(plusHtml, /colspan="2"[^>]*><span>Plus<\/span><\/td><td[^>]*><span>End<\/span><\/td>/);

  // 7. Wrapped w:sdt cell keeps C at col 0 and aligns vMerge to col 1.
  const wrapped = read([
    tr([tc('A', restart), tc('B', restart)]),
    tr([sdt(tc('C')), tc('', '<w:vMerge/>')]),
  ]).doc;
  const wrappedHtml = (await renderHtml(wrapped)).html;
  assert.match(wrappedHtml, /<td class="bp-table__td"><span>A<\/span><\/td><td class="bp-table__td" rowspan="2"><span>B<\/span><\/td>/);
  assert.match(wrappedHtml, /<tr><td class="bp-table__td"><span>C<\/span><\/td><\/tr>/);

  // 8. Out-of-range gridBefore is ignored so the vertical merge renders cleanly.
  const outOfRange = read([
    grid(2),
    `<w:tr><w:trPr><w:gridBefore w:val="+3"/></w:trPr>${tc('Big', span(2) + restart)}</w:tr>`,
    tr([tc('', span(2) + '<w:vMerge/>')]),
  ]).doc;
  const outOfRangeHtml = (await renderHtml(outOfRange)).html;
  assert.match(outOfRangeHtml, /colspan="2" rowspan="2"[^>]*><span>Big<\/span><\/td>/);

  // 9. gridBefore + gridAfter preserves all 3 columns; excess gridAfter past remaining columns is ignored.
  const centered = read([
    grid(3),
    `<w:tr><w:trPr><w:gridBefore w:val="1"/><w:gridAfter w:val="1"/></w:trPr>${tc('Mid')}</w:tr>`,
  ]).doc;
  const centeredHtml = (await renderHtml(centered)).html;
  assert.match(centeredHtml, /<tr><td class="bp-table__td"><\/td><td class="bp-table__td"><span>Mid<\/span><\/td><td class="bp-table__td"><\/td><\/tr>/);

  const fullWithAfter = read([
    grid(3),
    `<w:tr><w:trPr><w:gridAfter w:val="1"/></w:trPr>${tc('A')}${tc('B')}${tc('C')}</w:tr>`,
  ]).doc;
  const fullWithAfterHtml = (await renderHtml(fullWithAfter)).html;
  assert.match(fullWithAfterHtml, /<tr><td class="bp-table__td"><span>A<\/span><\/td><td class="bp-table__td"><span>B<\/span><\/td><td class="bp-table__td"><span>C<\/span><\/td><\/tr>/);

  // 10. >64 gridBefore/gridAfter within a declared tblGrid keep exact columns and merges.
  const wideGridMerge = read([
    grid(67),
    `<w:tr><w:trPr><w:gridBefore w:val="65"/></w:trPr>${tc('Anchor', restart)}${tc('End')}</w:tr>`,
    tr([tc('L', span(32)), tc('R', span(33)), tc('', '<w:vMerge/>'), tc('Tail')]),
  ]).doc;
  const wideGridMergeHtml = (await renderHtml(wideGridMerge)).html;
  assert.match(wideGridMergeHtml, /<td class="bp-table__td" rowspan="2"><span>Anchor<\/span><\/td><td class="bp-table__td"><span>End<\/span><\/td>/);

  const wideGridAfter = read([
    grid(66),
    `<w:tr><w:trPr><w:gridAfter w:val="65"/></w:trPr>${tc('First')}</w:tr>`,
  ]).doc;
  const wideGridAfterHtml = (await renderHtml(wideGridAfter)).html;
  assert.equal(wideGridAfterHtml.match(/<td class="bp-table__td">/g)?.length, 66);
});

test('Word import: w:gridBefore (in trPr or tblPrEx) offsets cells and vMerge to the true table grid', () => {
  const fromTrPr = read([
    tr([tc('A', restart), tc('B', restart), tc('C')]),
    `<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr>${tc('', '<w:vMerge/>')}${tc('D')}</w:tr>`,
  ]).doc;
  assert.equal(validate(fromTrPr).ok, true);
  assert.deepEqual(fromTrPr.blocks[0].rows, [
    [[text('A')], [text('B')], [text('C')]],
    [[], [], [text('D')]],
  ]);
  assert.deepEqual(fromTrPr.blocks[0].spans, [{ row: 0, col: 1, rowspan: 2 }]);
  assert.deepEqual(roundTrip(fromTrPr), fromTrPr.blocks[0]);

  const fromTblPrEx = read([
    tr([tc('A', restart), tc('B', restart), tc('C')]),
    `<w:tr><w:tblPrEx><w:gridBefore w:val="+1"/></w:tblPrEx>${tc('', '<w:vMerge/>')}${tc('D')}</w:tr>`,
  ]).doc;
  assert.equal(validate(fromTblPrEx).ok, true);
  assert.deepEqual(fromTblPrEx.blocks[0], fromTrPr.blocks[0]);

  // Un-clamped gridBefore mismatch (65 vs 64) does not falsely match despite the 64-col cap.
  const capOffset = read([
    `<w:tr><w:trPr><w:gridBefore w:val="65"/></w:trPr>${tc('A', restart)}</w:tr>`,
    `<w:tr><w:trPr><w:gridBefore w:val="64"/></w:trPr>${tc('', '<w:vMerge/>')}</w:tr>`,
  ]).doc;
  assert.equal(validate(capOffset).ok, true);
  assert.equal('spans' in capOffset.blocks[0], false);
});

test('Word import: vMerge compares un-clamped source gridSpan widths before the 64-column cap', () => {
  // 65-col restart must NOT absorb a 64-col continue just because both clamp to 64.
  const mismatch = read([
    tr([tc('Wide', span(65) + restart), tc('R0End')]),
    tr([tc('', span(64) + '<w:vMerge/>'), tc('R1B'), tc('R1End')]),
  ]).doc;
  assert.equal(validate(mismatch).ok, true);
  assert.deepEqual(mismatch.blocks[0].spans, [
    { row: 0, col: 0, colspan: 64 },
    { row: 1, col: 0, colspan: 64 },
  ]);
  assert.deepEqual(roundTrip(mismatch), mismatch.blocks[0]);

  // 65-col restart DOES absorb a matching 65-col continue.
  const matched = read([
    tr([tc('Wide', span(65) + restart), tc('R0End')]),
    tr([tc('', span(65) + '<w:vMerge/>'), tc('R1End')]),
  ]).doc;
  assert.equal(validate(matched).ok, true);
  assert.deepEqual(matched.blocks[0].spans, [{ row: 0, col: 0, rowspan: 2, colspan: 64 }]);
  assert.deepEqual(roundTrip(matched), matched.blocks[0]);

  // 65-col restart (clamped to 64) must not absorb 64+1 continues whose emitted width is 65.
  const splitOverflow = read([
    tr([tc('Wide', span(65) + restart)]),
    tr([tc('', span(64) + '<w:vMerge/>'), tc('', '<w:vMerge/>')]),
  ]).doc;
  assert.equal(validate(splitOverflow).ok, true);
  assert.deepEqual(splitOverflow.blocks[0].spans, [
    { row: 0, col: 0, colspan: 64 },
    { row: 1, col: 0, colspan: 64 },
  ]);
  assert.deepEqual(roundTrip(splitOverflow), splitOverflow.blocks[0]);
});

test('Word import: cells and rows wrapped in w:sdt/w:sdtContent keep their column order and vMerge alignment', () => {
  // Exact 2-col repro: row 2 wraps col 0 cell C in w:sdt while col 1 continues B's vertical merge.
  const wrapped = read([
    tr([tc('A', restart), tc('B', restart)]),
    tr([sdt(tc('C')), tc('', '<w:vMerge/>')]),
  ]).doc;
  assert.equal(validate(wrapped).ok, true);
  assert.deepEqual(wrapped.blocks[0].rows, [
    [[text('A')], [text('B')]],
    [[text('C')], []],
  ]);
  assert.deepEqual(wrapped.blocks[0].spans, [{ row: 0, col: 1, rowspan: 2 }]);
  assert.deepEqual(roundTrip(wrapped), wrapped.blocks[0]);

  // Nested w:sdt around a cell and w:sdt around a row preserve order and merges.
  const nested = read([
    tr([tc('A', restart), tc('B', restart)]),
    sdt(tr([sdt(sdt(tc('C'))), tc('', '<w:vMerge/>')])),
  ]).doc;
  assert.equal(validate(nested).ok, true);
  assert.deepEqual(nested.blocks[0], wrapped.blocks[0]);
});

test('Word import: out-of-range w:gridBefore (>= tblGrid gridCol count) is ignored and w:gridAfter preserves trailing columns', () => {
  // Two declared gridCols: gridBefore="+3" is out of range and ignored, so 2-col vertical merge succeeds.
  const outOfRange = read([
    grid(2),
    `<w:tr><w:trPr><w:gridBefore w:val="+3"/></w:trPr>${tc('Big', span(2) + restart)}</w:tr>`,
    tr([tc('', span(2) + '<w:vMerge/>')]),
  ]).doc;
  assert.equal(validate(outOfRange).ok, true);
  assert.deepEqual(outOfRange.blocks[0].rows, [
    [[text('Big')], []],
    [[], []],
  ]);
  assert.deepEqual(outOfRange.blocks[0].spans, [{ row: 0, col: 0, rowspan: 2, colspan: 2 }]);
  assert.deepEqual(roundTrip(outOfRange), outOfRange.blocks[0]);

  // gridBefore equal to gridCol count (2 === 2) is also out of range and ignored.
  const atBoundary = read([
    grid(2),
    `<w:tr><w:trPr><w:gridBefore w:val="2"/></w:trPr>${tc('Big', span(2) + restart)}</w:tr>`,
    tr([tc('', span(2) + '<w:vMerge/>')]),
  ]).doc;
  assert.equal(validate(atBoundary).ok, true);
  assert.deepEqual(atBoundary.blocks[0], outOfRange.blocks[0]);

  // 3-col table with gridBefore="1", 1 cell, gridAfter="1" exports all 3 columns.
  const withAfter = read([
    grid(3),
    `<w:tr><w:trPr><w:gridBefore w:val="1"/><w:gridAfter w:val="1"/></w:trPr>${tc('Mid')}</w:tr>`,
  ]).doc;
  assert.equal(validate(withAfter).ok, true);
  assert.deepEqual(withAfter.blocks[0].rows, [[[], [text('Mid')], []]]);
  assert.equal('spans' in withAfter.blocks[0], false);
  assert.deepEqual(roundTrip(withAfter), withAfter.blocks[0]);

  // Out-of-range gridAfter (>= declared gridCol count or exceeding remaining columns after gridBefore + cells) is ignored.
  const badAfter = read([
    grid(2),
    `<w:tr><w:trPr><w:gridAfter w:val="2"/></w:trPr>${tc('A')}${tc('B')}</w:tr>`,
  ]).doc;
  assert.equal(validate(badAfter).ok, true);
  assert.deepEqual(badAfter.blocks[0].rows, [[[text('A')], [text('B')]]]);

  // 3-col table with 3 populated cells and gridAfter="1" stays 3 columns (never becomes 4).
  const fullRowAfter = read([
    grid(3),
    `<w:tr><w:trPr><w:gridAfter w:val="1"/></w:trPr>${tc('A')}${tc('B')}${tc('C')}</w:tr>`,
  ]).doc;
  assert.equal(validate(fullRowAfter).ok, true);
  assert.deepEqual(fullRowAfter.blocks[0].rows, [[[text('A')], [text('B')], [text('C')]]]);
  assert.equal('spans' in fullRowAfter.blocks[0], false);
  assert.deepEqual(roundTrip(fullRowAfter), fullRowAfter.blocks[0]);

  // 3-col table with gridBefore="1", 1 cell, and gridAfter="2" (1+1+2 > 3) ignores excess gridAfter.
  const partialOverflowAfter = read([
    grid(3),
    `<w:tr><w:trPr><w:gridBefore w:val="1"/><w:gridAfter w:val="2"/></w:trPr>${tc('Mid')}</w:tr>`,
  ]).doc;
  assert.equal(validate(partialOverflowAfter).ok, true);
  assert.deepEqual(partialOverflowAfter.blocks[0].rows, [[[], [text('Mid')]]]);
  assert.deepEqual(roundTrip(partialOverflowAfter), partialOverflowAfter.blocks[0]);
});

test('Word import: gridBefore and gridAfter above 64 are preserved when they fit a declared tblGrid', () => {
  // 67-col tblGrid: gridBefore="65" aligns column 65 (1-based 66) with 32+33 preceding spans below.
  const wideBefore = read([
    grid(67),
    `<w:tr><w:trPr><w:gridBefore w:val="65"/></w:trPr>${tc('Anchor', restart)}${tc('End')}</w:tr>`,
    tr([tc('L', span(32)), tc('R', span(33)), tc('', '<w:vMerge/>'), tc('Tail')]),
  ]).doc;
  assert.equal(validate(wideBefore).ok, true);
  assert.equal(wideBefore.blocks[0].rows[0].length, 67);
  assert.equal(wideBefore.blocks[0].rows[1].length, 67);
  assert.deepEqual(wideBefore.blocks[0].rows[0][65], [text('Anchor')]);
  assert.deepEqual(wideBefore.blocks[0].rows[0][66], [text('End')]);
  assert.deepEqual(wideBefore.blocks[0].spans, [
    { row: 0, col: 65, rowspan: 2 },
    { row: 1, col: 0, colspan: 32 },
    { row: 1, col: 32, colspan: 33 },
  ]);
  assert.deepEqual(roundTrip(wideBefore), wideBefore.blocks[0]);

  // 66-col tblGrid: 1 cell + gridAfter="65" preserves all 66 columns through import and round-trip.
  const wideAfter = read([
    grid(66),
    `<w:tr><w:trPr><w:gridAfter w:val="65"/></w:trPr>${tc('First')}</w:tr>`,
  ]).doc;
  assert.equal(validate(wideAfter).ok, true);
  assert.equal(wideAfter.blocks[0].rows[0].length, 66);
  assert.deepEqual(wideAfter.blocks[0].rows[0][0], [text('First')]);
  assert.equal('spans' in wideAfter.blocks[0], false);
  const wideAfterRt = roundTrip(wideAfter);
  assert.equal(wideAfterRt.rows[0].length, 66);
  assert.deepEqual(wideAfterRt, wideAfter.blocks[0]);
});

test('Word import: tables exceeding the column or expanded cell budget fail with a clear import error before padding', () => {
  // Huge tblGrid + large gridBefore exceeds the 1,000-column budget.
  const tooWideBefore = read([
    grid(1002),
    `<w:tr><w:trPr><w:gridBefore w:val="1000"/></w:trPr>${tc('X')}</w:tr>`,
  ]);
  assert.equal(tooWideBefore.doc, undefined);
  assert.match(tooWideBefore.error, /table is too wide/);

  // Huge tblGrid + large gridAfter exceeds the 1,000-column budget.
  const tooWideAfter = read([
    grid(1002),
    `<w:tr><w:trPr><w:gridAfter w:val="1000"/></w:trPr>${tc('X')}</w:tr>`,
  ]);
  assert.equal(tooWideAfter.doc, undefined);
  assert.match(tooWideAfter.error, /table is too wide/);

  // Moderate 500-column grid across 251 rows (125,500 expanded cells) exceeds the 100,000-cell budget before padding.
  const tooManyCells = read([
    grid(500),
    `<w:tr><w:trPr><w:gridBefore w:val="499"/></w:trPr>${tc('Wide')}</w:tr>`,
    ...Array.from({ length: 250 }, () => tr([tc('x')])),
  ]);
  assert.equal(tooManyCells.doc, undefined);
  assert.match(tooManyCells.error, /table has too many cells/);
});
