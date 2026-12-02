// SPDX-License-Identifier: Apache-2.0
// import reads a Word file: a .docx built here with zip.js holds a title, a Heading2, marks and a link,
// a numbered list with a nested bullet, a table with a header row and a picture, and imports to a valid doc.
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
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const p = (inner, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inner}</w:p>`;
const r = (text, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const item = (text, ilvl) => p(r(text), `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="1"/></w:numPr>`);
const cell = (text) => `<w:tc>${p(r(text))}</w:tc>`;
const picture = '<w:r><w:drawing><wp:inline><wp:extent cx="9525" cy="9525"/><wp:docPr id="1" name="Picture 1" descr="A red dot"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId4"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';

const body = [
  p(r('Quarterly notes'), '<w:pStyle w:val="Title"/>'),
  p(r('Setup'), '<w:pStyle w:val="Heading2"/>'),
  p([r('Read '), r('this', '<w:b/>'), r(' and '), r('that', '<w:i/>'), r(', '), r('old', '<w:strike/>'), r(' run '), r('npm test', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>'), r(' and see '), `<w:hyperlink r:id="rId3">${r('the site', '<w:rStyle w:val="Hyperlink"/>')}</w:hyperlink>`, r('.'), '<w:r><w:footnoteReference w:id="1"/></w:r>'].join('')),
  item('First', 0),
  item('Nested', 1),
  item('Second', 0),
  `<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('Name')}${cell('Value')}</w:tr><w:tr>${cell('a &amp; b')}${cell('1')}</w:tr></w:tbl>`,
  p(picture),
].join('\n');

const lvl = (ilvl, fmt, start) => `<w:lvl w:ilvl="${ilvl}"><w:start w:val="${start}"/><w:numFmt w:val="${fmt}"/></w:lvl>`;
const docx = zip([
  { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
  { name: '_rels/.rels', data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>` },
  { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8"?>\n<w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>` },
  { name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/numbering" Target="numbering.xml"/><Relationship Id="rId3" Type="${REL}/hyperlink" Target="https://example.com/guide" TargetMode="External"/><Relationship Id="rId4" Type="${REL}/image" Target="media/image1.png"/></Relationships>` },
  { name: 'word/styles.xml', data: `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style></w:styles>` },
  { name: 'word/numbering.xml', data: `<?xml version="1.0"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0">${lvl(0, 'decimal', 3)}${lvl(1, 'bullet', 1)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>` },
  { name: 'word/media/image1.png', data: PNG },
]);
const file = path.join(tmp, 'notes.docx');
fs.writeFileSync(file, docx);
const t = (value) => ({ type: 'text', value });

test('a .docx imports to a valid doc: title, heading, marks, link, nested list with its start, table, picture beside -o', async () => {
  const out = path.join(tmp, 'out', 'notes.json');
  fs.mkdirSync(path.dirname(out));
  const res = await call(['import', file, '-o', out]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal((await call(['validate', out])).status, 0);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Quarterly notes');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'table', 'image']);
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, content: [t('Setup')] });
  assert.deepEqual(doc.blocks[1].content, [
    t('Read '), { type: 'strong', children: [t('this')] }, t(' and '), { type: 'em', children: [t('that')] }, t(', '),
    { type: 'strikethrough', children: [t('old')] }, t(' run '), { type: 'code', value: 'npm test' }, t(' and see '),
    { type: 'link', href: 'https://example.com/guide', children: [t('the site')] }, t('.'),
  ]);
  assert.deepEqual(doc.blocks[2], {
    type: 'list', ordered: true, start: 3,
    items: [{ content: [t('First')], children: [{ type: 'list', ordered: false, items: [{ content: [t('Nested')] }] }] }, { content: [t('Second')] }],
  });
  assert.deepEqual(doc.blocks[3], { type: 'table', head: [[t('Name')], [t('Value')]], rows: [[[t('a & b')], [t('1')]]] });
  assert.deepEqual(doc.blocks[4], { type: 'image', src: 'notes-image-1.png', alt: 'A red dot' });
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'out', 'notes-image-1.png')), PNG);
  assert.match(res.stderr, /docx_note_left_out/);
});

test('on stdout the picture is left out with one notice, and each dropped thing is a notice', async () => {
  const res = await call(['import', file, '--json']);
  assert.equal(res.status, 0, res.stderr);
  const { doc, notices } = JSON.parse(res.stdout);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.deepEqual(notices.map((n) => n.code).sort(), ['docx_images_left_out', 'docx_note_left_out']);
});

test('a folder imports its .docx files beside its notes', async () => {
  const dir = path.join(tmp, 'folder');
  fs.mkdirSync(path.join(dir, 'in'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'in', 'a.docx'), docx);
  fs.writeFileSync(path.join(dir, 'in', 'b.md'), '# B\n');
  const res = await call(['import', path.join(dir, 'in'), '-o', path.join(dir, 'out')]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'out', 'a.json'), 'utf8')).title, 'Quarterly notes');
  assert.ok(fs.existsSync(path.join(dir, 'out', 'a-image-1.png')));
  assert.ok(fs.existsSync(path.join(dir, 'out', 'b.json')));
});

test('a file that is not a zip is a read error, exit 2', async () => {
  const bad = path.join(tmp, 'bad.docx');
  fs.writeFileSync(bad, 'not a zip at all, just words');
  const res = await call(['import', bad]);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /not a Word file import reads: not a zip file/);
});

test('unzip refuses an entry past its cap, and one that inflates past the size it claims', () => {
  const packed = zip([{ name: 'a', data: Buffer.alloc(100000) }]);
  assert.equal(unzip(packed).read('a').length, 100000);
  assert.throws(() => unzip(packed, { entry: 1000 }).read('a'), { code: 'ZIP' });
  const lying = Buffer.from(packed);
  const directory = lying.readUInt32LE(lying.length - 22 + 16);
  lying.writeUInt32LE(10, directory + 24); // the central directory claims 10 bytes
  assert.throws(() => unzip(lying).read('a'), { code: 'ZIP' });
});
