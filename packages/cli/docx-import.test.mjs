// SPDX-License-Identifier: Apache-2.0
// import reads a Word file: a small .docx packed here with zip.js holds a title, a Heading2, a link and
// marks, a nested numbered list, a table with a header row and a picture, and imports to a valid doc.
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

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const run = (text, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (inner, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inner}</w:p>`;
const item = (text, level) => p(run(text), `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr>`);
const cell = (inner) => `<w:tc>${p(inner)}</w:tc>`;
const picture = `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:docPr id="1" name="Picture 1" descr="A red dot"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:embed="rId11"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>
${p(run('Field guide'), '<w:pStyle w:val="Title"/>')}
${p(run('Setup'), '<w:pStyle w:val="Heading2"/>')}
${p(`${run('Read ')}${run('this', '<w:b/>')}${run(' and ')}<w:hyperlink r:id="rId10">${run('the site')}</w:hyperlink>${run(' &amp; more', '<w:i/><w:strike/>')}`)}
${item('One', 0)}${item('Inner', 1)}${item('Two', 0)}
<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr>${cell(run('Name'))}${cell(run('Value'))}</w:tr><w:tr>${cell(run('port'))}${cell(run('8080', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>'))}</w:tr></w:tbl>
${p(picture)}
<w:sectPr/></w:body></w:document>`;
const stylesXml = `<w:styles ${W}>
<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
</w:styles>`;
const numberingXml = `<w:numbering ${W}>
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="3"/><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;
const relsXml = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/guide?a=1&amp;b=2" TargetMode="External"/>
<Relationship Id="rId11" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>
</Relationships>`;
const docx = zip([
  { name: '[Content_Types].xml', data: '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
  { name: 'word/document.xml', data: documentXml },
  { name: 'word/styles.xml', data: stylesXml },
  { name: 'word/numbering.xml', data: numberingXml },
  { name: 'word/_rels/document.xml.rels', data: relsXml },
  { name: 'word/media/image1.png', data: PNG },
]);
const file = path.join(tmp, 'guide.docx');
fs.writeFileSync(file, docx);
const t = (value) => ({ type: 'text', value });

test('a .docx imports to a valid doc: title, heading, marks and link, nested list with its start, table head, picture beside -o', async () => {
  const out = path.join(tmp, 'out', 'guide.json');
  fs.mkdirSync(path.dirname(out));
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  assert.equal((await call(['validate', out])).status, 0);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, content: [t('Setup')] },
    { type: 'paragraph', content: [t('Read '), { type: 'strong', children: [t('this')] }, t(' and '), { type: 'link', href: 'https://example.com/guide?a=1&b=2', children: [t('the site')] }, { type: 'strikethrough', children: [{ type: 'em', children: [t(' & more')] }] }] },
    { type: 'list', ordered: true, start: 3, items: [{ content: [t('One')], children: [{ type: 'list', ordered: false, items: [[t('Inner')]] }] }, [t('Two')]] },
    { type: 'table', head: [[t('Name')], [t('Value')]], rows: [[[t('port')], [{ type: 'code', value: '8080' }]]] },
    { type: 'image', src: 'guide-image-1.png', alt: 'A red dot' },
  ]);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'out', 'guide-image-1.png')), PNG);
});

test('on stdout the picture is left out with one notice, and a folder imports a .docx beside Markdown', async () => {
  const r = await call(['import', file, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const { doc, notices } = JSON.parse(r.stdout);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.deepEqual(notices.map((n) => n.code), ['docx_images_left_out']);
  const dir = path.join(tmp, 'notes');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'guide.docx'), docx);
  fs.writeFileSync(path.join(dir, 'a.md'), '# A\n');
  const f = await call(['import', dir, '-o', path.join(tmp, 'docs')]);
  assert.equal(f.status, 0, f.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'docs', 'guide.json'), 'utf8')).title, 'Field guide');
  assert.ok(fs.existsSync(path.join(tmp, 'docs', 'guide-image-1.png')));
  assert.equal((await call(['import', dir, '-o', path.join(tmp, 'docs'), '--check'])).status, 0);
});

test('a file that is not a Word file is a read error, and a zip that unpacks past the limit is refused', async () => {
  const bad = path.join(tmp, 'bad.docx');
  fs.writeFileSync(bad, 'not a zip');
  const r = await call(['import', bad, '--json']);
  assert.equal(r.status, 2);
  assert.match(JSON.parse(r.stdout).error.message, /^not a Word file: /);
  const bomb = zip([{ name: 'word/document.xml', data: Buffer.alloc(100_000) }]);
  assert.throws(() => unzip(bomb, { maxEntry: 1000 }).read('word/document.xml'), /unpacks past the size limit/);
  // A size written smaller than the data unpacks to is caught while unpacking, not trusted.
  const lying = Buffer.from(bomb);
  const central = lying.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  lying.writeUInt32LE(10, central + 24);
  assert.throws(() => unzip(lying, { maxEntry: 1000 }).read('word/document.xml'), /unpacks past the size limit|is damaged/);
});
