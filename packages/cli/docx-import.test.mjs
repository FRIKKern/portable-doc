// SPDX-License-Identifier: Apache-2.0
// import reads a Word file: a .docx built here with zip.js imports to a doc with its title, a heading, marks,
// a link, a nested numbered list, a table and its picture, and that doc passes validate. unzip refuses a zip bomb.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { unzip } from './unzip.js';
import { zip } from './zip.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-docx-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const RT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const p = (inner, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inner}</w:p>`;
const r = (text, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const item = (text, ilvl) => p(r(text), `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="1"/></w:numPr>`);
const cell = (text) => `<w:tc>${p(r(text))}</w:tc>`;
const picture = '<w:r><w:drawing><wp:inline xmlns:wp="wp"><wp:extent cx="1905000" cy="952500"/><wp:docPr id="1" name="Picture 1" descr="Map of the bay"/><a:graphic xmlns:a="a"><a:graphicData><pic:pic xmlns:pic="pic"><pic:blipFill><a:blip r:embed="rId2"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
const body = [
  p(r('Harbour guide'), '<w:pStyle w:val="Title"/>'),
  p(r('Tides'), '<w:pStyle w:val="Heading2"/>'),
  p(`${r('See ')}<w:hyperlink r:id="rId1">${r('the chart', '<w:rStyle w:val="Hyperlink"/>')}</w:hyperlink>${r(' &amp; bring', '<w:b/>')}${r(' rope', '<w:b/>')}${r(' slowly', '<w:i/>')}${r(' not', '<w:strike/>')}${r('knot --tight', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>')}`),
  item('Cast off', 0),
  item('Row', 0),
  item('Steady', 1),
  `<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('Tide')}${cell('Time')}</w:tr><w:tr>${cell('High')}${cell('06:12')}</w:tr></w:tbl>`,
  p(`${picture}<w:r><w:footnoteReference w:id="1"/></w:r>`),
].join('');
const docx = zip([
  { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
  { name: '_rels/.rels', data: `<?xml version="1.0"?><Relationships><Relationship Id="rId1" Type="${RT}/officeDocument" Target="word/document.xml"/></Relationships>` },
  { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>` },
  { name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0"?><Relationships><Relationship Id="rId1" Type="${RT}/hyperlink" Target="https://example.com/tides" TargetMode="External"/><Relationship Id="rId2" Type="${RT}/image" Target="media/image1.png"/><Relationship Id="rId3" Type="${RT}/styles" Target="styles.xml"/><Relationship Id="rId4" Type="${RT}/numbering" Target="numbering.xml"/></Relationships>` },
  { name: 'word/styles.xml', data: `<w:styles ${W}><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style></w:styles>` },
  { name: 'word/numbering.xml', data: `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="3"/><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>` },
  { name: 'word/media/image1.png', data: png, store: true },
]);
const text = (value) => [{ type: 'text', value }];
const want = {
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 2, content: text('Tides') },
    { type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'link', href: 'https://example.com/tides', children: text('the chart') }, { type: 'strong', children: text(' & bring rope') }, { type: 'em', children: text(' slowly') }, { type: 'strikethrough', children: text(' not') }, { type: 'code', value: 'knot --tight' }] },
    { type: 'list', ordered: true, start: 3, items: [{ content: text('Cast off') }, { content: text('Row'), children: [{ type: 'list', ordered: false, items: [{ content: text('Steady') }] }] }] },
    { type: 'table', head: [text('Tide'), text('Time')], rows: [[text('High'), text('06:12')]] },
    { type: 'image', src: './guide-images/image1.png', alt: 'Map of the bay', width: 200, height: 100 },
  ],
};

test('import file.docx -o writes a doc with title, heading, marks, link, nested list, table and image that passes validate', async () => {
  const file = path.join(tmp, 'guide.docx');
  fs.writeFileSync(file, docx);
  const out = path.join(tmp, 'out', 'guide.json');
  fs.mkdirSync(path.dirname(out));
  const got = await call(['import', file, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  assert.deepEqual(JSON.parse(got.stdout).notices, [{ code: 'docx_dropped', path: '/blocks/3', line: 8, fix: 'a footnote' }]);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), want);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'out', 'guide-images', 'image1.png')), png);
  const valid = await call(['validate', out]);
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);

  // Without -o the picture has nowhere to go: left out, one notice; a folder imports a .docx beside .md notes.
  const bare = await call(['import', file]);
  assert.equal(bare.status, 0, bare.stderr);
  assert.deepEqual(JSON.parse(bare.stdout).blocks, want.blocks.slice(0, 4));
  assert.match(bare.stderr, /guide\.docx:8: docx_dropped at \/blocks\/3: an image \(Map of the bay\): give -o/);
  fs.mkdirSync(path.join(tmp, 'notes'));
  fs.writeFileSync(path.join(tmp, 'notes', 'guide.docx'), docx);
  fs.writeFileSync(path.join(tmp, 'notes', 'a.md'), '# A\n');
  const folder = await call(['import', path.join(tmp, 'notes'), '-o', path.join(tmp, 'docs')]);
  assert.equal(folder.status, 0, folder.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmp, 'docs', 'guide.json'), 'utf8')), want);
  assert.ok(fs.existsSync(path.join(tmp, 'docs', 'guide-images', 'image1.png')));
});

test('unzip refuses a zip past its limits and an entry that inflates past the size it declares', async () => {
  const bytes = zip([{ name: 'big.txt', data: 'a'.repeat(5000) }]);
  assert.equal(unzip(bytes).get('big.txt').length, 5000);
  assert.throws(() => unzip(bytes, { entries: 10, entry: 1000, total: 1000 }), /big\.txt unpacks past 1000 bytes/);
  const lying = Buffer.from(bytes);
  lying.writeUInt32LE(10, lying.readUInt32LE(lying.length - 22 + 16) + 24); // the directory's size: 10 bytes
  assert.throws(() => unzip(lying), /big\.txt does not inflate to its size/);
  const broken = path.join(tmp, 'broken.docx');
  fs.writeFileSync(broken, 'not a zip');
  const got = await call(['import', broken]);
  assert.equal(got.status, 2);
  assert.match(got.stderr, /broken\.docx: not a zip file this reader can open: no end of central directory/);
});
