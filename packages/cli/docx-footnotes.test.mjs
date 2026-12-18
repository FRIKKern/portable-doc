// Word import keeps footnotes and endnotes: each reference is a [n] marker where it stood, and the notes,
// footnotes first then endnotes, land in one footnote block at the end, with their marks and links.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readDocx } from './docx-import.js';
import { zip } from './zip.js';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const text = (value) => ({ type: 'text', value });
const r = (words, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${words}</w:t></w:r>`;
const ref = (kind, id) => `<w:r><w:rPr><w:rStyle w:val="${kind[0].toUpperCase()}${kind.slice(1)}Reference"/></w:rPr><w:${kind}Reference w:id="${id}"/></w:r>`;
const own = (kind) => `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:${kind}Ref/></w:r>`;
const note = (kind, id, inner, type = '') => `<w:${kind} w:id="${id}"${type ? ` w:type="${type}"` : ''}>${inner}</w:${kind}>`;
const part = (kind, notes) => `<?xml version="1.0"?><w:${kind}s ${W}>${note(kind, -1, '<w:p><w:r><w:separator/></w:r></w:p>', 'separator')}${note(kind, 0, '<w:p><w:r><w:continuationSeparator/></w:r></w:p>', 'continuationSeparator')}${notes}</w:${kind}s>`;
const word = (body, extra = []) => zip([{ name: 'word/document.xml', data: `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>` }, ...extra]);

const footnotes = part(
  'footnote',
  note('footnote', 2, `<w:p>${own('footnote')}${r(' Tables are ')}${r('printed', '<w:b/>')}${r(' at ')}<w:hyperlink r:id="rId1">${r('the office')}</w:hyperlink>${r('.')}</w:p>`) +
    note('footnote', 1, `<w:p>${own('footnote')}${r(' Spring tides run higher.')}</w:p><w:p>${r('Neap tides run lower.')}</w:p>`),
);
const endnotes = part('endnote', note('endnote', 1, `<w:p>${own('endnote')}${r(' Measured in 2025.')}</w:p>`));
const footnoteRels = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/hyperlink" Target="https://example.com/tables" TargetMode="External"/></Relationships>`;

test('two footnotes (one with bold and a link) and an endnote: three markers in place, the notes in one footnote block in order', () => {
  // The endnote's reference comes first in the text, yet footnotes are numbered first.
  const body = `<w:p>${r('High water')}${ref('endnote', 1)}${r(' is at six.')}${ref('footnote', 1)}</w:p><w:p>${r('Low water at noon.', '<w:i/>')}${ref('footnote', 2)}</w:p>`;
  const got = readDocx(word(body, [{ name: 'word/footnotes.xml', data: footnotes }, { name: 'word/endnotes.xml', data: endnotes }, { name: 'word/_rels/footnotes.xml.rels', data: footnoteRels }]));
  assert.equal(got.error, undefined);
  assert.deepEqual(got.notices, []);
  assert.deepEqual(got.doc.blocks.slice(0, 2), [
    { type: 'paragraph', content: [text('High water[3] is at six.[1]')] },
    { type: 'paragraph', content: [{ type: 'em', children: [text('Low water at noon.')] }, text('[2]')] },
  ]);
  assert.deepEqual(got.doc.blocks[2], {
    type: 'footnote',
    notes: [
      { text: 'Spring tides run higher. Neap tides run lower.', content: [text('Spring tides run higher.'), text('\n'), text('Neap tides run lower.')] },
      {
        text: 'Tables are printed at the office.',
        content: [text('Tables are '), { type: 'strong', children: [text('printed')] }, text(' at '), { type: 'link', href: 'https://example.com/tables', children: [text('the office')] }, text('.')],
      },
      { text: 'Measured in 2025.', content: [text('Measured in 2025.')] },
    ],
  });
  assert.equal(got.doc.blocks.length, 3);
});

test('a comment is still left out, with a notice worded for comments only', () => {
  const body = `<w:p><w:commentRangeStart w:id="0"/>${r('Checked.')}<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>${ref('footnote', 1)}</w:p>`;
  const got = readDocx(word(body, [{ name: 'word/footnotes.xml', data: footnotes }]));
  assert.deepEqual(got.notices, [{ code: 'docx_left_out', path: '/blocks', count: 1, fix: '1 × a comment left out' }]);
  assert.deepEqual(got.doc.blocks[0], { type: 'paragraph', content: [text('Checked.[1]')] });
  assert.equal(got.doc.blocks[1].notes[0].text, 'Spring tides run higher. Neap tides run lower.');
});

test('a .docx with no footnotes part imports as before: no footnote block, no notice', () => {
  const got = readDocx(word(`<w:p>${r('Plain words.')}</w:p>`));
  assert.equal(got.error, undefined);
  assert.deepEqual(got.notices, []);
  assert.deepEqual(got.doc.blocks, [{ type: 'paragraph', content: [text('Plain words.')] }]);
});

test('a reference with no footnotes part is left out with a notice, never an error', () => {
  const got = readDocx(word(`<w:p>${r('Words.')}${ref('footnote', 1)}</w:p>`));
  assert.equal(got.error, undefined);
  assert.deepEqual(got.doc.blocks, [{ type: 'paragraph', content: [text('Words.')] }]);
  assert.deepEqual(got.notices.map((n) => n.fix), ['1 × a footnote reference whose note is missing left out']);
});

// A note's blank pieces at its start were shifted off one at a time, each shift moving every piece after it: square time.
test('a footnote opening with 100,000 empty and blank runs, under 1 MB zipped, imports in linear time with its words trimmed', () => {
  const blank = '<w:r/><w:r><w:t xml:space="preserve"> </w:t></w:r>'.repeat(50_000);
  const fn = part('footnote', note('footnote', 1, `<w:p>${blank}${r(' Spring tides run higher. ')}${blank}</w:p>`));
  const bytes = word(`<w:p>${r('High water.')}${ref('footnote', 1)}</w:p>`, [{ name: 'word/footnotes.xml', data: fn }]);
  assert.ok(bytes.length < 1_000_000, String(bytes.length));
  const got = underBudget(600, () => readDocx(bytes));
  assert.equal(got.error, undefined);
  assert.deepEqual(got.doc.blocks, [
    { type: 'paragraph', content: [text('High water.[1]')] },
    { type: 'footnote', notes: [{ text: 'Spring tides run higher.', content: [text('Spring tides run higher.')] }] },
  ]);
});
