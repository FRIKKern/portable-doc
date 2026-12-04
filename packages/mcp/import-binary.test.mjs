// SPDX-License-Identifier: Apache-2.0
// The import tool reads a Word, OpenDocument, PowerPoint, Excel or EPUB file sent as base64 data: the doc,
// notices and images portable-doc import gives for the same file, under the same zip limits. Synthetic files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { ENTRY_CAP_MB, zip } from '../cli/zip.js';
import { BINARY, FORMATS } from './tools/import.js';
import { MAX_MESSAGE_BYTES } from './stdio.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-import-binary-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const files = (parts) => zip(Object.entries(parts).map(([name, data]) => ({ name, data, ...(name === 'mimetype' ? { store: true } : {}) })));
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

const W = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"`;
const wp = (words) => `<w:p><w:r><w:t>${words}</w:t></w:r></w:p>`;
const picture = '<w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="Picture 1" descr="A map"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const P = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
const O = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
const container = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
const opf = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Tide book</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c1" href="chapter-1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="chapter-2.xhtml" media-type="application/xhtml+xml"/><item id="map" href="images/map.png" media-type="image/png"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>';
const xhtml = (body) => `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${body}</body></html>`;

// One file per binary format; a format added to BINARY needs one here.
const SAMPLES = {
  epub: files({
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': container,
    'EPUB/package.opf': opf,
    'EPUB/chapter-1.xhtml': xhtml('<h1>First</h1><p>See <a href="chapter-2.xhtml#later">later</a>.</p><img src="images/map.png" alt="Map"/><script>x()</script>'),
    'EPUB/chapter-2.xhtml': xhtml('<h1>Second</h1><h2 id="later">Later</h2><p>Pack water.</p>'),
    'EPUB/images/map.png': png,
  }),
  docx: files({
    'word/document.xml': `<?xml version="1.0"?><w:document ${W}><w:body>${wp('Pack water.')}${wp('Mind the tide.')}${picture}<w:p><w:hyperlink w:anchor="_Toc1"><w:r><w:t>inside</w:t></w:r></w:hyperlink></w:p></w:body></w:document>`,
    'word/_rels/document.xml.rels': rels([['rId1', 'image', 'media/image1.png']]),
    'word/media/image1.png': png,
    'docProps/core.xml': '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Field guide</dc:title></cp:coreProperties>',
  }),
  odt: files({ 'content.xml': `<?xml version="1.0"?><office:document-content ${O}><office:body><office:text><text:h text:outline-level="1">Tides</text:h><text:p>Pack water.</text:p></office:text></office:body></office:document-content>` }),
  xlsx: files({
    'xl/workbook.xml': `<?xml version="1.0"?><workbook ${S}><sheets><sheet name="Depths" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([['rId1', 'worksheet', 'worksheets/sheet1.xml']]),
    'xl/worksheets/sheet1.xml': `<?xml version="1.0"?><worksheet ${S}><sheetData><row><c t="inlineStr"><is><t>Site</t></is></c><c t="inlineStr"><is><t>Depth</t></is></c></row><row><c t="inlineStr"><is><t>Reef</t></is></c><c><v>12</v></c></row></sheetData></worksheet>`,
  }),
  pptx: files({
    'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation ${P}><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels([['rId2', 'slide', 'slides/slide1.xml']]),
    'ppt/slides/slide1.xml': `<?xml version="1.0"?><p:sld ${P}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>Reefs</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
  }),
};

const call = (args) => callTool({}, 'import', args);
const invalid = (args, cause) =>
  assert.rejects(call(args), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams, e.message);
    assert.match(e.message, cause);
    return true;
  });

/** What portable-doc import <dir>/doc.<ext> -o <dir>/doc.json --json [--ids] gives: { doc, notices, files: { name: base64 } }. */
async function cli(format, bytes, extra = []) {
  const dir = fs.mkdtempSync(path.join(tmp, `${format}-`));
  const file = path.join(dir, `doc.${BINARY[format].ends[0]}`);
  fs.writeFileSync(file, bytes);
  let stdout = '';
  let stderr = '';
  const io = { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const code = await main(['import', file, '-o', path.join(dir, 'doc.json'), '--json', ...extra], io);
  const out = { code, said: JSON.parse(stdout) };
  if (code !== 0) return out;
  out.doc = JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8'));
  out.files = {};
  for (const name of fs.readdirSync(dir, { recursive: true }).sort()) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isFile() && !/^doc\.[a-z]+$/.test(name)) out.files[name.split(path.sep).join('/')] = fs.readFileSync(full).toString('base64');
  }
  return out;
}

test('import takes data, its formats are the text rows then the binary rows, and only format is required', () => {
  const tool = TOOLS.find((t) => t.name === 'import');
  assert.deepEqual(tool.inputSchema.required, ['format']);
  assert.deepEqual(tool.inputSchema.properties.format.enum, [...Object.keys(FORMATS), ...Object.keys(BINARY)]);
  assert.deepEqual(Object.keys(BINARY), ['epub', 'docx', 'odt', 'xlsx', 'pptx']);
  assert.deepEqual(Object.keys(SAMPLES).sort(), Object.keys(BINARY).sort(), 'each binary format has a sample');
  for (const name of Object.keys(BINARY)) assert.ok(tool.description.includes(name) && tool.inputSchema.properties.data.description.includes(name), name);
});

for (const format of Object.keys(SAMPLES)) {
  test(`${format} as data: the same doc, notices and images as portable-doc import`, async () => {
    const want = await cli(format, SAMPLES[format]);
    assert.equal(want.code, 0, JSON.stringify(want.said));
    const reply = await call({ data: SAMPLES[format].toString('base64'), format });
    assert.equal(reply.isError, undefined);
    const { doc, notices, images } = reply.structuredContent;
    assert.deepEqual(doc, want.doc);
    assert.deepEqual(notices, want.said.notices);
    assert.deepEqual(Object.fromEntries(images.map((i) => [i.name, i.data])), want.files);
  });
}

test('the samples carry what the readers give: docx a title, an image and a left-out notice; epub both chapters and its image', async () => {
  const docx = (await call({ data: SAMPLES.docx.toString('base64'), format: 'docx', name: 'guide' })).structuredContent;
  assert.equal(docx.doc.title, 'Field guide');
  assert.deepEqual(docx.images, [{ name: 'guide-images/image1.png', mime: 'image/png', data: png.toString('base64') }]);
  assert.ok(docx.doc.blocks.some((b) => b.type === 'image' && b.src === './guide-images/image1.png'));
  assert.ok(docx.notices.some((n) => n.code === 'docx_left_out'));
  const epub = (await call({ data: SAMPLES.epub.toString('base64'), format: 'epub' })).structuredContent;
  assert.equal(epub.doc.title, 'Tide book');
  assert.match(JSON.stringify(epub.doc), /Pack water/);
  assert.equal(epub.images.length, 1);
  const xlsx = (await call({ data: SAMPLES.xlsx.toString('base64'), format: 'xlsx' })).structuredContent;
  assert.equal(xlsx.doc.blocks[0].type, 'table');
});

test('ids: true gives the ids portable-doc import --ids gives', async () => {
  for (const format of ['docx', 'epub']) {
    const want = await cli(format, SAMPLES[format], ['--ids']);
    const { doc, notices } = (await call({ data: SAMPLES[format].toString('base64'), format, ids: true })).structuredContent;
    assert.deepEqual(doc, want.doc, format);
    assert.deepEqual(notices, want.said.notices, format);
    assert.ok(notices.some((n) => n.code === 'id_added'), format);
  }
});

test('data past 16 MiB is refused from its length, before any character is decoded or checked', async () => {
  const data = '!'.repeat(Math.ceil(((MAX_MESSAGE_BYTES + 1024 * 1024) / 3) * 4));
  await invalid({ data, format: 'docx' }, new RegExp(`data is over ${MAX_MESSAGE_BYTES} bytes`));
});

test('a zip bomb gives the zip reader\'s limit, as InvalidParams, not a crash', async () => {
  const bomb = zip([{ name: 'word/document.xml', data: Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024) }]);
  const want = await cli('docx', bomb);
  assert.equal(want.code, 2);
  assert.match(want.said.error.message, new RegExp(`inflates past ${ENTRY_CAP_MB} MB`));
  await invalid({ data: bomb.toString('base64'), format: 'docx' }, new RegExp(`inflates past ${ENTRY_CAP_MB} MB`));
});

test('bad base64, data with a text format, text with a binary one, and both or neither are InvalidParams naming the cause', async () => {
  await invalid({ data: 'not base64!', format: 'docx' }, /data is not base64/);
  await invalid({ data: 'abc', format: 'docx' }, /data is not base64/);
  await invalid({ data: SAMPLES.docx.toString('base64'), format: 'markdown' }, /markdown is a text format.*not data/);
  await invalid({ text: 'x', format: 'docx' }, /docx is a binary format.*not text/);
  await invalid({ text: '# a', data: SAMPLES.docx.toString('base64'), format: 'docx' }, /text or data, not both/);
  await invalid({ format: 'docx' }, /docx is a binary format: send the file's bytes as base64 data;/);
  await invalid({ format: 'markdown' }, /markdown is a text format: send the file's text as text;/);
  await invalid({ data: Buffer.from('not a zip').toString('base64'), format: 'xlsx' }, /the Excel workbook in data does not read: not a zip file/);
});
