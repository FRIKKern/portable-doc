// SPDX-License-Identifier: Apache-2.0
// import reads a Word file (.docx): title and heading styles, numbered lists nested with their start, a table
// with its header row, a link, marks and a picture written beside -o. A zip that would inflate past its sizes is refused.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { unzip } from './unzip.js';
import { zip } from './zip.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-docx-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const NS = [
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
].join(' ');
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const p = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;
const r = (text, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const item = (text, ilvl) => p(r(text), `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="1"/></w:numPr>`);
const cell = (text) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${p(r(text))}</w:tc>`;
const picture = '<w:r><w:drawing><wp:inline><wp:extent cx="9525" cy="9525"/><wp:docPr id="1" name="Picture 1" descr="A red dot"/>'
  + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:embed="rId2"/>'
  + '</pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';

const document = `${XML}<w:document ${NS}><w:body>
${p(r('Quarterly notes'), '<w:pStyle w:val="Title"/>')}
${p(r('Plan &amp; steps'), '<w:pStyle w:val="Heading2"/>')}
${p(r('Bold', '<w:b/>') + r(' and ') + r('italic', '<w:i/>') + r(' and ') + r('gone', '<w:strike/>') + r(' and ') + r('npm test', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>') + r('.'))}
${item('First', 0)}${item('Second', 0)}${item('Nested', 1)}${item('Third', 0)}
<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>
<w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('Name')}${cell('Size')}</w:tr><w:tr>${cell('Dot')}${cell('1 px')}</w:tr></w:tbl>
${p(r('See ') + `<w:hyperlink r:id="rId1">${r('the guide', '<w:rStyle w:val="Hyperlink"/>')}</w:hyperlink>` + r('.'))}
${p(picture)}
${p(r('A claim') + '<w:r><w:footnoteReference w:id="1"/></w:r>')}
<w:sectPr/></w:body></w:document>`;

const styles = `${XML}<w:styles ${NS}>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>
</w:styles>`;

const numbering = `${XML}<w:numbering ${NS}>
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="3"/><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;

const rels = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/guide" TargetMode="External"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>
</Relationships>`;

const docx = zip([
  { name: '[Content_Types].xml', data: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>` },
  { name: 'word/document.xml', data: document },
  { name: 'word/styles.xml', data: styles },
  { name: 'word/numbering.xml', data: numbering },
  { name: 'word/_rels/document.xml.rels', data: rels },
  { name: 'word/media/image1.png', data: PNG, store: true },
]);
const file = path.join(tmp, 'report.docx');
fs.writeFileSync(file, docx);
const t = (value) => ({ type: 'text', value });

test('a Word file imports to a valid doc: title, heading, marks, a nested numbered list, a table, a link and its picture', async () => {
  const out = path.join(tmp, 'out', 'report.json');
  fs.mkdirSync(path.dirname(out));
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /report\.docx: docx_note_left_out at \/blocks\/6: /);
  assert.equal((await call(['validate', out])).status, 0);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Quarterly notes');
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, content: [t('Plan & steps')] },
    { type: 'paragraph', content: [
      { type: 'strong', children: [t('Bold')] }, t(' and '), { type: 'em', children: [t('italic')] }, t(' and '),
      { type: 'strikethrough', children: [t('gone')] }, t(' and '), { type: 'code', value: 'npm test' }, t('.'),
    ] },
    { type: 'list', ordered: true, start: 3, items: [
      [t('First')],
      { content: [t('Second')], children: [{ type: 'list', ordered: false, items: [[t('Nested')]] }] },
      [t('Third')],
    ] },
    { type: 'table', head: [[t('Name')], [t('Size')]], rows: [[[t('Dot')], [t('1 px')]]] },
    { type: 'paragraph', content: [t('See '), { type: 'link', href: 'https://example.com/guide', children: [t('the guide')] }, t('.')] },
    { type: 'image', src: 'report-image1.png', alt: 'A red dot' },
    { type: 'paragraph', content: [t('A claim')] },
  ]);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'out', 'report-image1.png')), PNG);
});

test('on stdout the picture is left out with one notice; a folder imports its .docx beside its Markdown', async () => {
  const r = await call(['import', file, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const { doc, notices } = JSON.parse(r.stdout);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.deepEqual(notices.find((n) => n.code === 'docx_images_left_out'), { code: 'docx_images_left_out', path: '/blocks', count: 1, fix: 'give -o so each picture is written beside the doc' });

  const notes = path.join(tmp, 'notes');
  fs.mkdirSync(notes);
  fs.writeFileSync(path.join(notes, 'plan.docx'), docx);
  fs.writeFileSync(path.join(notes, 'readme.md'), '# Readme\n');
  const docs = path.join(tmp, 'docs');
  const f = await call(['import', notes, '-o', docs]);
  assert.equal(f.status, 0, f.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(docs, 'plan.json'), 'utf8')).title, 'Quarterly notes');
  assert.ok(fs.existsSync(path.join(docs, 'plan-image1.png')));
  assert.ok(fs.existsSync(path.join(docs, 'readme.json')));
});

test('a .docx that is not a zip is a read error, exit 2', async () => {
  const bad = path.join(tmp, 'bad.docx');
  fs.writeFileSync(bad, 'plain text, not a zip');
  const r = await call(['import', bad]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not a Word document import reads: not a zip file/);
});

test('unzip refuses an entry past its cap, and one that inflates past the size its directory gives', () => {
  const packed = zip([{ name: 'zeros', data: Buffer.alloc(100000) }]);
  assert.equal(unzip(packed).read('zeros').length, 100000);
  assert.throws(() => unzip(packed, { entries: 10, entry: 1000, total: 1000 }).read('zeros'), /past the 1000 byte cap/);
  // A bomb's directory says it is small: inflating stops at that size and the entry is refused.
  const lying = Buffer.from(packed);
  const start = lying.readUInt32LE(lying.length - 22 + 16);
  lying.writeUInt32LE(10, start + 24);
  assert.throws(() => unzip(lying).read('zeros'), (error) => error.code === 'BAD_ZIP' && /inflate/.test(error.message));
});
