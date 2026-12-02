import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readDocx } from './docx-import.js';
import { zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-docx-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const text = (value) => ({ type: 'text', value });
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const p = (inner, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inner}</w:p>`;
const r = (words, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${words}</w:t></w:r>`;
const li = (words, level) => p(r(words), `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr>`);
const cell = (words) => `<w:tc>${p(r(words))}</w:tc>`;

const document = `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>
${p(r('Field guide'), '<w:pStyle w:val="Title"/>')}
${p(r('Tides &amp; times'), '<w:pStyle w:val="Heading2"/>')}
${p(`${r('Plain ')}${r('bold', '<w:b/>')}${r(' and ')}${r('italic', '<w:i/>')}${r('gone', '<w:strike/>')}${r('npm test', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>')}<w:hyperlink r:id="rId9">${r('the site', '<w:rStyle w:val="Hyperlink"/>')}</w:hyperlink><w:hyperlink w:anchor="_Toc1">${r('inside')}</w:hyperlink>`)}
${li('First', 0)}${li('Nested', 1)}${li('Second', 0)}
<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('Name')}${cell('Depth')}</w:tr><w:tr>${cell('Reef')}${cell('12')}</w:tr></w:tbl>
${p('<w:r><w:drawing><wp:inline><wp:extent cx="95250" cy="47625"/><wp:docPr id="1" name="Picture 1" descr="A small map"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>')}
<w:sectPr/></w:body></w:document>`;
const styles = `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style><w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/></w:rPr></w:style></w:styles>`;
const numbering = `<?xml version="1.0"?><w:numbering ${W}><w:abstractNum w:abstractNumId="4"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="4"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"/></w:lvlOverride></w:num></w:numbering>`;
const rels = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="${REL}/hyperlink" Target="https://example.com/tides" TargetMode="External"/><Relationship Id="rId10" Type="${REL}/image" Target="media/image1.png"/></Relationships>`;
const docx = (entries) => {
  const file = path.join(tmp, `${entries.length}-guide.docx`);
  fs.writeFileSync(file, zip(entries));
  return file;
};

test('import file.docx -o: a Heading2, a numbered nested list, a table, a link, marks and an image come through to a doc that passes validate', () => {
  const file = docx([
    { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
    { name: 'word/document.xml', data: document },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/numbering.xml', data: numbering },
    { name: 'word/_rels/document.xml.rels', data: rels },
    { name: 'word/media/image1.png', data: png },
  ]);
  const out = path.join(tmp, 'guide.json');
  const res = run(['import', file, '-o', out]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /docx_left_out at \/blocks: 1 × a link to a place within the document/);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, content: [text('Tides & times')] });
  assert.deepEqual(doc.blocks[1].content, [
    text('Plain '),
    { type: 'strong', children: [text('bold')] },
    text(' and '),
    { type: 'em', children: [text('italic')] },
    { type: 'strikethrough', children: [text('gone')] },
    { type: 'code', value: 'npm test' },
    { type: 'link', href: 'https://example.com/tides', children: [text('the site')] },
    text('inside'),
  ]);
  assert.deepEqual(doc.blocks[2], {
    type: 'list',
    ordered: true,
    start: 3,
    items: [{ content: [text('First')], children: [{ type: 'list', items: [{ content: [text('Nested')] }] }] }, { content: [text('Second')] }],
  });
  assert.deepEqual(doc.blocks[3], { type: 'table', head: [[text('Name')], [text('Depth')]], rows: [[[text('Reef')], [text('12')]]] });
  assert.deepEqual(doc.blocks[4], { type: 'image', src: './guide-images/image1.png', alt: 'A small map', width: 10, height: 5 });
  assert.equal(doc.blocks.length, 5);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'guide-images', 'image1.png')), png);
  const v = run(['validate', out]);
  assert.equal(v.status, 0, v.stdout + v.stderr);
});

test('import file.docx: a zip with no word/document.xml is refused, exit 2; without -o it is a usage error', () => {
  const file = docx([{ name: 'readme.txt', data: 'not Word' }]);
  const res = run(['import', file, '-o', path.join(tmp, 'none.json')]);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /not a Word file/);
  assert.ok(!fs.existsSync(path.join(tmp, 'none.json')));
  const bare = run(['import', file]);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /needs -o/);
});

// task-de5f3c6bcd6a99c5: a text box inside a text box was read again at every level above it, 2^depth times.
const box = (inner) => `<w:r><w:drawing><wp:anchor><a:graphic><a:graphicData><w:txbxContent>${inner}</w:txbxContent></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
const vmlBox = (inner) => `<w:r><w:pict><v:shape><v:textbox><w:txbxContent>${inner}</w:txbxContent></v:textbox></v:shape></w:pict></w:r>`;
const nested = (depth, wrap = box) => {
  let inner = p(r(`box ${depth}`));
  for (let k = depth - 1; k >= 0; k--) inner = p(r(k ? `box ${k}` : 'page') + wrap(inner));
  return inner;
};
const wordFile = (body) => zip([{ name: 'word/document.xml', data: `<?xml version="1.0"?><w:document ${W} xmlns:v="urn:schemas-microsoft-com:vml"><w:body>${body}</w:body></w:document>` }]);

test('a .docx with 30 nested text boxes, under 1 KB, imports within 1 s, each box read once: 31 paragraphs', () => {
  const bytes = wordFile(nested(30));
  assert.ok(bytes.length < 1024, `${bytes.length} bytes`);
  const got = underBudget(1000, () => readDocx(bytes));
  assert.equal(got.error, undefined);
  assert.equal(got.doc.blocks.length, 31);
  assert.deepEqual(got.doc.blocks.map((b) => b.content[0].value), ['page', ...Array.from({ length: 30 }, (_, k) => `box ${k + 1}`)]);
});

test('nested VML text boxes, and several nested boxes side by side, are each read once too', () => {
  const vml = underBudget(1000, () => readDocx(wordFile(nested(30, vmlBox))));
  assert.equal(vml.doc.blocks.length, 31);
  const side = underBudget(1000, () => readDocx(wordFile(p(r('two') + box(nested(20)) + box(nested(20))))));
  assert.equal(side.doc.blocks.length, 1 + 2 * 21);
});

test('text boxes nested deeper than the cap are left out with a notice, never a stack overflow', () => {
  const got = underBudget(1000, () => readDocx(wordFile(nested(2000))));
  assert.equal(got.error, undefined);
  assert.ok(got.doc.blocks.length > 1 && got.doc.blocks.length < 2000, String(got.doc.blocks.length));
  assert.match(got.notices.map((n) => n.fix).join('\n'), /text box nested more than \d+ deep/);
});

// A paragraph nested in a table cell's paragraph (under w:hyperlink, w:ins, w:smartTag) was read again for each paragraph around it.
test('a table cell of paragraphs nested 1400 deep around 40,000 runs, under 3 KB, imports within 1 s, its words read once', () => {
  for (const wrap of ['w:hyperlink', 'w:ins', 'w:smartTag']) {
    let inner = '<w:r><w:t>x</w:t></w:r>'.repeat(40_000);
    for (let k = 0; k < 1400; k++) inner = `<w:p><${wrap}>${inner}</${wrap}></w:p>`;
    const bytes = wordFile(`<w:tbl><w:tr><w:tc>${inner}</w:tc></w:tr></w:tbl>`);
    assert.ok(bytes.length < 3072, `${bytes.length} bytes`);
    const got = underBudget(1000, () => readDocx(bytes));
    assert.equal(got.error, undefined, wrap);
    assert.deepEqual(got.doc.blocks[0].rows, [[[text('x'.repeat(40_000))]]], wrap);
  }
});

test('a table cell keeps the words of its own paragraphs, a nested table and its text boxes, once each', () => {
  const cellBody = p(r('one') + box(p(r('in box') + box(p(r('deeper')))))) + '<w:tbl><w:tr><w:tc>' + p(r('nested cell')) + '</w:tc></w:tr></w:tbl>' + p(r('two'));
  const got = readDocx(wordFile(`<w:tbl><w:tr><w:tc>${cellBody}</w:tc></w:tr></w:tbl>`));
  const [cellContent] = got.doc.blocks[0].rows[0];
  assert.deepEqual(cellContent.map((n) => n.value), ['one', '\n', 'in box', '\n', 'deeper', '\n', 'nested cell', '\n', 'two']);
});

test('wrappers nested 100,000 deep around the body or a paragraph cost no call stack', () => {
  for (const [open, close] of [['<w:sdt><w:sdtContent>', '</w:sdtContent></w:sdt>'], ['<w:ins>', '</w:ins>']]) {
    const deep = open.repeat(100_000) + p(r('deep')) + close.repeat(100_000);
    for (const body of [deep, p(open.repeat(100_000) + r('deep') + close.repeat(100_000))]) {
      const got = underBudget(1000, () => readDocx(wordFile(body)));
      assert.equal(got.error, undefined);
      assert.deepEqual(got.doc.blocks, [{ type: 'paragraph', content: [text('deep')] }]);
    }
  }
});
