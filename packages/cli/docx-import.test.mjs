// SPDX-License-Identifier: Apache-2.0
// import reads a Word file: the Title style as the title, a Heading2 as a heading, a numbered list with a
// nested bullet, a table with a header row, a link, bold and monospace runs, and a picture written beside -o.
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
const DRAW = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const run = (text, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;
const item = (text, level) => p(run(text), `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr>`);
const tc = (text) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${p(run(text))}</w:tc>`;

const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W} ${DRAW}><w:body>
${p(run('Field notes'), '<w:pStyle w:val="Title"/>')}
${p(run('Setup'), '<w:pStyle w:val="Heading2"/>')}
${p(`${run('Read the ')}${run('guide', '<w:b/>')}${run(' at ')}<w:hyperlink r:id="rId9">${run('example.com')}</w:hyperlink>${run(' then ')}${run('npm i', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>')}`)}
${item('First', 0)}${item('Inner', 1)}${item('Second', 0)}
<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr>${tc('Name')}${tc('Size')}</w:tr><w:tr>${tc('a &amp; b')}${tc('1')}</w:tr></w:tbl>
${p('<w:r><w:drawing><wp:inline><wp:extent cx="9525" cy="9525"/><wp:docPr id="1" name="Picture 1" descr="A small square"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>')}
<w:sectPr/></w:body></w:document>`;

const style = (id, name, extra = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${extra}</w:style>`;
const styles = `<w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${style('Title', 'Title', '<w:basedOn w:val="Normal"/>')}${style('Heading2', 'heading 2', '<w:basedOn w:val="Normal"/><w:rPr><w:b/></w:rPr>')}</w:styles>`;
const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="3"/><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
const rels = (list) => `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, external]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;

const docx = zip([
  { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
  { name: '_rels/.rels', data: rels([['rId1', 'officeDocument', 'word/document.xml']]) },
  { name: 'word/document.xml', data: document },
  { name: 'word/_rels/document.xml.rels', data: rels([['rId1', 'styles', 'styles.xml'], ['rId2', 'numbering', 'numbering.xml'], ['rId9', 'hyperlink', 'https://example.com/', true], ['rId10', 'image', 'media/image1.png']]) },
  { name: 'word/styles.xml', data: styles },
  { name: 'word/numbering.xml', data: numbering },
  { name: 'word/media/image1.png', data: PNG, store: true },
]);
const file = path.join(tmp, 'notes.docx');
fs.writeFileSync(file, docx);
const t = (value) => ({ type: 'text', value });

test('a .docx imports to a valid doc: title, heading, nested list with its start, table, link, marks, picture beside -o', async () => {
  const out = path.join(tmp, 'out', 'notes.json');
  fs.mkdirSync(path.dirname(out));
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const v = await call(['validate', out]);
  assert.equal(v.status, 0, v.stdout + v.stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Field notes');
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, content: [t('Setup')] },
    { type: 'paragraph', content: [t('Read the '), { type: 'strong', children: [t('guide')] }, t(' at '), { type: 'link', href: 'https://example.com/', children: [t('example.com')] }, t(' then '), { type: 'code', value: 'npm i' }] },
    { type: 'list', ordered: true, start: 3, items: [{ content: [t('First')], children: [{ type: 'list', ordered: false, items: [[t('Inner')]] }] }, [t('Second')]] },
    { type: 'table', head: [[t('Name')], [t('Size')]], rows: [[[t('a & b')], [t('1')]]] },
    { type: 'image', src: 'notes-image-1.png', alt: 'A small square' },
  ]);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'out', 'notes-image-1.png')), PNG);
});

test('on stdout the picture is left out with one notice; a folder imports its .docx beside its notes', async () => {
  const r = await call(['import', file, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const json = JSON.parse(r.stdout);
  assert.equal(json.doc.blocks.some((b) => b.type === 'image'), false);
  assert.deepEqual(json.notices.map((n) => n.code), ['docx_images_left_out']);
  const folder = path.join(tmp, 'notes');
  fs.mkdirSync(folder);
  fs.copyFileSync(file, path.join(folder, 'a.docx'));
  fs.writeFileSync(path.join(folder, 'b.md'), '# B\n');
  const f = await call(['import', folder, '-o', path.join(tmp, 'docs')]);
  assert.equal(f.status, 0, f.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'docs', 'a.json'), 'utf8')).title, 'Field notes');
  assert.ok(fs.existsSync(path.join(tmp, 'docs', 'a-image-1.png')));
});

test('a file that is not a zip is a read error, exit 2', async () => {
  const bad = path.join(tmp, 'bad.docx');
  fs.writeFileSync(bad, 'not a zip');
  const r = await call(['import', bad]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not a Word file import reads: it is not a zip file/);
});

test('unzip reads stored and deflated entries back, and refuses one that unpacks past its limit', () => {
  const big = Buffer.alloc(1 << 20);
  const z = unzip(zip([{ name: 'a.txt', data: 'hello' }, { name: 'zeros', data: big }]));
  assert.deepEqual(z.names, ['a.txt', 'zeros']);
  assert.equal(z.read('a.txt').toString(), 'hello');
  assert.deepEqual(z.read('zeros'), big);
  assert.throws(() => unzip(zip([{ name: 'zeros', data: big }]), { maxEntry: 1000 }).read('zeros'), /over the 1000 limit/);
  assert.throws(() => unzip(zip([{ name: 'zeros', data: big }]), { maxTotal: 1000 }).read('zeros'), /past the 1000 byte limit/);
});
