// SPDX-License-Identifier: Apache-2.0
// import reads a Word file: a small .docx packed here with zip.js holds a title, a Heading2, marks, a link,
// a numbered list with a nested bullet, a table with a header row and a picture; it imports to a valid doc.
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
const DRAW = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

const p = (style, runs, extra = '') => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${extra}</w:pPr>${runs}</w:p>`;
const r = (text, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const li = (ilvl, numId, text) => p('ListParagraph', r(text), `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr>`);
const cell = (text) => `<w:tc>${p('', r(text))}</w:tc>`;

const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W} ${DRAW}><w:body>
${p('Title', r('Quarterly notes'))}
${p('Heading2', r('Plan &amp; scope'))}
${p('', `${r('Read ')}${r('this', '<w:b/>')}${r(' and ')}${r('that', '<w:i/>')}${r(', not ')}${r('old', '<w:strike/>')}${r(', run ')}${r('npm test', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>')}${r(' or see ')}<w:hyperlink r:id="rLink">${r('the guide')}</w:hyperlink>`)}
${li(0, 1, 'One')}
${li(1, 1, 'Nested')}
${li(0, 1, 'Two')}
<w:tbl><w:tblPr/><w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('Name')}${cell('Count')}</w:tr><w:tr>${cell('Apples')}${cell('3')}</w:tr></w:tbl>
<w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="Picture 1" descr="A chart of sales"/><a:graphic><a:graphicData><a:blip r:embed="rImg"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>
<w:sectPr/></w:body></w:document>`;

const styles = `<?xml version="1.0" encoding="UTF-8"?>
<w:styles ${W}>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/></w:style>
</w:styles>`;

const numbering = `<?xml version="1.0" encoding="UTF-8"?>
<w:numbering ${W}>
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="3"/><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;

const docx = (body = document) =>
  zip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: 'word/document.xml', data: body },
    {
      name: 'word/_rels/document.xml.rels',
      data: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rStyles" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rNum" Type="${REL}/numbering" Target="numbering.xml"/>
<Relationship Id="rLink" Type="${REL}/hyperlink" Target="https://example.com/guide" TargetMode="External"/><Relationship Id="rImg" Type="${REL}/image" Target="media/image1.png"/></Relationships>`,
    },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/numbering.xml', data: numbering },
    { name: 'word/media/image1.png', data: PNG, store: true },
  ]);

const file = path.join(tmp, 'notes.docx');
fs.writeFileSync(file, docx());
const t = (value) => ({ type: 'text', value });

test('a .docx imports to a valid doc: title, heading, marks, link, nested list with its start, table head and the picture beside -o', async () => {
  const out = path.join(tmp, 'out', 'notes.json');
  fs.mkdirSync(path.dirname(out));
  const res = await call(['import', file, '-o', out]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stderr, '');
  assert.equal((await call(['validate', out])).status, 0);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Quarterly notes');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'table', 'image']);
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, content: [t('Plan & scope')] });
  assert.deepEqual(doc.blocks[1].content, [
    t('Read '), { type: 'strong', children: [t('this')] }, t(' and '), { type: 'em', children: [t('that')] }, t(', not '),
    { type: 'strikethrough', children: [t('old')] }, t(', run '), { type: 'code', value: 'npm test' }, t(' or see '),
    { type: 'link', href: 'https://example.com/guide', children: [t('the guide')] },
  ]);
  assert.deepEqual(doc.blocks[2], {
    type: 'list', ordered: true, start: 3,
    items: [{ content: [t('One')], children: [{ type: 'list', ordered: false, items: [[t('Nested')]] }] }, [t('Two')]],
  });
  assert.deepEqual(doc.blocks[3], { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('Apples')], [t('3')]]] });
  assert.deepEqual(doc.blocks[4], { type: 'image', src: 'notes-image-1.png', alt: 'A chart of sales' });
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'out', 'notes-image-1.png')), PNG);
});

test('on stdout the picture is left out with one notice, and a folder imports its .docx beside its notes', async () => {
  const res = await call(['import', file]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).blocks.some((b) => b.type === 'image'), false);
  assert.match(res.stderr, /docx_images_left_out at \/blocks: give -o/);
  const dir = path.join(tmp, 'folder');
  fs.mkdirSync(path.join(dir, 'in'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'in', 'a.docx'), docx());
  fs.writeFileSync(path.join(dir, 'in', 'b.md'), '# B\n');
  const folder = await call(['import', path.join(dir, 'in'), '-o', path.join(dir, 'out')]);
  assert.equal(folder.status, 0, folder.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'out', 'a.json'), 'utf8')).title, 'Quarterly notes');
  assert.ok(fs.existsSync(path.join(dir, 'out', 'a-image-1.png')));
  assert.equal((await call(['import', path.join(dir, 'in'), '-o', path.join(dir, 'out'), '--check'])).status, 0);
});

test('a file that is not a zip, or a zip bomb, is refused with a plain message and exit 2', async () => {
  fs.writeFileSync(path.join(tmp, 'bad.docx'), 'not a zip');
  const bad = await call(['import', path.join(tmp, 'bad.docx')]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /not a Word file import reads: not a zip file/);
  // A 4 MB part that claims to hold 100 bytes: inflating stops at the size it names.
  const bomb = zip([{ name: 'word/document.xml', data: Buffer.alloc(4 * 1024 * 1024) }]);
  bomb.writeUInt32LE(100, bomb.length - 22 - 46 - 'word/document.xml'.length + 24);
  fs.writeFileSync(path.join(tmp, 'bomb.docx'), bomb);
  const res = await call(['import', path.join(tmp, 'bomb.docx')]);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /does not unpack to the size it names/);
  // An honest entry past the limit is refused before it is inflated.
  const big = zip([{ name: 'a', data: Buffer.alloc(5000) }]);
  assert.throws(() => unzip(big, { entry: 1000 }).read('a'), /unpacks past the size limit/);
});
