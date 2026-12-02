// SPDX-License-Identifier: Apache-2.0
// import reads a Word file: headings, nested lists, a table, a link, marks and a picture, built here with zip.js.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { zip } from './zip.js';
import { unzip } from './unzip.js';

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
const p = (style, inner) => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${inner}</w:p>`;
const r = (words, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${words}</w:t></w:r>`;
const item = (numId, ilvl, words) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr></w:pPr>${r(words)}</w:p>`;
const cell = (words) => `<w:tc><w:p>${r(words)}</w:p></w:tc>`;
const picture = '<w:r><w:drawing><wp:inline xmlns:wp="wp"><wp:docPr id="1" name="Picture 1" descr="A tiny chart"/><a:graphic xmlns:a="a"><a:graphicData><pic:pic xmlns:pic="pic"><pic:blipFill><a:blip r:embed="rIdImg"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';

const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>
${p('Title', r('Field guide'))}
${p('Heading2', r('Getting started'))}
<w:p>${r('Read ')}${r('this', '<w:b/>')}${r(' and ')}${r('that', '<w:i/><w:strike/>')}${r(', run ')}${r('npm test', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>')}${r(', see ')}<w:hyperlink r:id="rIdLink">${r('the site')}</w:hyperlink>${r('.')}<w:r><w:footnoteReference w:id="1"/></w:r></w:p>
${item(1, 0, 'First step')}
${item(1, 1, 'A bullet under it')}
${item(1, 0, 'Second step')}
<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('Name')}${cell('Size')}</w:tr><w:tr>${cell('Alpha &amp; beta')}${cell('3')}</w:tr></w:tbl>
<w:p>${picture}</w:p>
<w:sectPr/>
</w:body></w:document>`;

const styles = `<w:styles ${W}>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
</w:styles>`;

const numbering = `<w:numbering ${W}>
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="3"/><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;

const rels = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdLink" Type="hyperlink" Target="https://example.com/guide" TargetMode="External"/>
<Relationship Id="rIdImg" Type="image" Target="media/image1.png"/>
</Relationships>`;

const docx = zip([
  { name: '[Content_Types].xml', data: '<Types/>' },
  { name: 'word/document.xml', data: document },
  { name: 'word/styles.xml', data: styles },
  { name: 'word/numbering.xml', data: numbering },
  { name: 'word/_rels/document.xml.rels', data: rels },
  { name: 'word/media/image1.png', data: PNG, store: true },
]);
const file = path.join(tmp, 'guide.docx');
fs.writeFileSync(file, docx);
const t = (value) => ({ type: 'text', value });

test('a Word file imports to a valid doc: title, heading, marks, link, nested list, table and the picture beside -o', async () => {
  const out = path.join(tmp, 'out', 'guide.json');
  fs.mkdirSync(path.dirname(out));
  const res = await call(['import', file, '-o', out]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /docx_note_left_out/);
  const valid = await call(['validate', out]);
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'table', 'image']);
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, content: [t('Getting started')] });
  assert.deepEqual(doc.blocks[1].content, [
    t('Read '), { type: 'strong', children: [t('this')] }, t(' and '), { type: 'em', children: [{ type: 'strikethrough', children: [t('that')] }] },
    t(', run '), { type: 'code', value: 'npm test' }, t(', see '), { type: 'link', href: 'https://example.com/guide', children: [t('the site')] }, t('.'),
  ]);
  assert.deepEqual(doc.blocks[2], {
    type: 'list', ordered: true, start: 3,
    items: [{ content: [t('First step')], children: [{ type: 'list', ordered: false, items: [[t('A bullet under it')]] }] }, [t('Second step')]],
  });
  assert.deepEqual(doc.blocks[3], { type: 'table', head: [[t('Name')], [t('Size')]], rows: [[[t('Alpha & beta')], [t('3')]]] });
  assert.deepEqual(doc.blocks[4], { type: 'image', src: 'guide-image-1.png', alt: 'A tiny chart' });
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'out', 'guide-image-1.png')), PNG);
});

test('on stdout the picture is left out with a notice, and a folder imports its .docx beside its notes', async () => {
  const res = await call(['import', file, '--json']);
  assert.equal(res.status, 0, res.stderr);
  const { doc, notices } = JSON.parse(res.stdout);
  assert.ok(!doc.blocks.some((b) => b.type === 'image'));
  assert.deepEqual(notices.map((n) => n.code).sort(), ['docx_image_left_out', 'docx_note_left_out']);
  const folder = path.join(tmp, 'notes');
  fs.mkdirSync(folder);
  fs.copyFileSync(file, path.join(folder, 'guide.docx'));
  const docs = path.join(tmp, 'docs');
  const all = await call(['import', folder, '-o', docs]);
  assert.equal(all.status, 0, all.stderr);
  assert.ok(fs.existsSync(path.join(docs, 'guide.json')) && fs.existsSync(path.join(docs, 'guide-image-1.png')));
  assert.equal((await call(['import', folder, '-o', docs, '--check'])).status, 0);
});

test('a file that is not a Word file is a read error, and a zip that would unpack past its cap is refused', async () => {
  const bad = path.join(tmp, 'bad.docx');
  fs.writeFileSync(bad, 'not a zip');
  const res = await call(['import', bad]);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /not a Word file/);
  const bomb = zip([{ name: 'big.txt', data: Buffer.alloc(1 << 20) }]);
  assert.throws(() => unzip(bomb, { maxBytes: 1000 }), { code: 'BAD_ZIP' });
  assert.equal(unzip(bomb).get('big.txt').length, 1 << 20);
});
