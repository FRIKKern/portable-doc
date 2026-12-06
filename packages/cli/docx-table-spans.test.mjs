import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toDocx } from './docx.js';
import { readDocx } from './docx-import.js';
import { unzip, zip } from './zip.js';

// Word merges a cell across columns with w:gridSpan and down rows with w:vMerge (restart, then continue below).
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const text = (value) => ({ type: 'text', value });
const tc = (words, props = '') => `<w:tc>${props ? `<w:tcPr>${props}</w:tcPr>` : ''}<w:p>${words ? `<w:r><w:t>${words}</w:t></w:r>` : ''}</w:p></w:tc>`;
const tr = (cells, head) => `<w:tr>${head ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.join('')}</w:tr>`;
const span = (n) => `<w:gridSpan w:val="${n}"/>`;
const restart = '<w:vMerge w:val="restart"/>';
const read = (rows) => readDocx(zip([{ name: 'word/document.xml', data: `<?xml version="1.0"?><w:document ${W}><w:body><w:tbl>${rows.join('')}</w:tbl><w:sectPr/></w:body></w:document>` }]));
const documentXml = (doc) => unzip(toDocx(doc, { files: false }).data).find((e) => e.name === 'word/document.xml').data.toString('utf8');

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
