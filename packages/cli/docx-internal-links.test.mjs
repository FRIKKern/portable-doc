import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anchorsOf } from './doc-anchors.js';
import { readDocx } from './docx-import.js';
import { zip } from './zip.js';

// Word's table of contents and its cross-references are links to bookmarks (w:anchor) set in the headings.
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const text = (value) => ({ type: 'text', value });
const p = (inner, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${inner}</w:p>`;
const r = (words) => `<w:r><w:t xml:space="preserve">${words}</w:t></w:r>`;
const mark = (name, id) => `<w:bookmarkStart w:id="${id}" w:name="${name}"/>`;
const end = (id) => `<w:bookmarkEnd w:id="${id}"/>`;
const to = (anchor, words) => `<w:hyperlink w:anchor="${anchor}" w:history="1">${r(words)}</w:hyperlink>`;
const styles = `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/></w:style></w:styles>`;
const read = (body) =>
  readDocx(
    zip([
      { name: 'word/document.xml', data: `<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>` },
      { name: 'word/styles.xml', data: styles },
    ]),
  );
const links = (doc) => JSON.stringify(doc.blocks).match(/"href":"[^"]*"/g) ?? [];

test('Word import: a TOC and a cross-reference to bookmarks in headings read as #links to those headings, with no left-out notice', () => {
  const toc = [
    p(`<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${to('_Toc1', 'Getting started')}`, 'TOC1'),
    p(to('_Toc2', 'Install'), 'TOC1'),
    p(`${to('_Toc3', 'Getting started')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`, 'TOC1'),
  ];
  const got = read(
    `<w:sdt><w:sdtContent>${toc.join('')}</w:sdtContent></w:sdt>` +
      p(`${mark('_GoBack', 9)}${end(9)}${mark('_Toc1', 1)}${r('Getting started')}${end(1)}`, 'Heading1') +
      p(`${r('See ')}${to('_Ref7', 'Install')}${r(' first.')}`) +
      p(`${mark('_Toc2', 2)}${mark('_Ref7', 7)}${r('Install')}${end(7)}${end(2)}`, 'Heading1') +
      p(`${mark('_Toc3', 3)}${r('Getting started')}${end(3)}`, 'Heading1'),
  );
  assert.deepEqual(got.notices, []);
  assert.deepEqual(links(got.doc), ['"href":"#getting-started"', '"href":"#install"', '"href":"#getting-started-2"', '"href":"#install"']);
  assert.deepEqual(got.doc.blocks[0], { type: 'paragraph', content: [{ type: 'link', href: '#getting-started', children: [text('Getting started')] }] });
  assert.deepEqual(got.doc.blocks[4].content, [text('See '), { type: 'link', href: '#install', children: [text('Install')] }, text(' first.')]);
  // Every #anchor is one the doc's headings give, as check and render name them.
  const names = anchorsOf(got.doc);
  for (const href of links(got.doc)) assert.ok(names.has(href.slice(9, -1)), href);
});

test('Word import: a link to a missing bookmark, to one in a plain paragraph or in an empty heading keeps its words with the notice', () => {
  const got = read(
    p(`${r('See ')}${to('_Toc404', 'Gone')}${r(', ')}${to('_Ref5', 'Plain')}${r(' and ')}${to('_Toc6', 'Empty')}`) +
      p(`${mark('_Ref5', 5)}${r('A plain paragraph')}${end(5)}`) +
      p(`${mark('_Toc6', 6)}${end(6)}`, 'Heading1'),
  );
  assert.deepEqual(links(got.doc), []);
  assert.deepEqual(got.notices, [{ code: 'docx_left_out', path: '/blocks', count: 3, fix: '3 × a link to a place within the document (its words kept) left out' }]);
  assert.equal(got.doc.blocks[0].content.map((n) => n.value).join(''), 'See Gone, Plain and Empty');
  assert.equal(got.doc.blocks.length, 2);
});
