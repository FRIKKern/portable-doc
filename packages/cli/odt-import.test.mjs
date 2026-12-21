import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MAX_DEPTH } from '@portable-doc/validate';
import { readOdt } from './odt-import.js';
import { ENTRY_CAP_MB, zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-odt-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const text = (value) => ({ type: 'text', value });
const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"';
const content = (body, styles = '') => `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3">${styles}<office:body><office:text>${body}</office:text></office:body></office:document-content>`;
const p = (inner, style) => `<text:p${style ? ` text:style-name="${style}"` : ''}>${inner}</text:p>`;
const span = (words, style) => `<text:span text:style-name="${style}">${words}</text:span>`;
const cell = (words) => `<table:table-cell office:value-type="string">${p(words)}</table:table-cell>`;
const item = (inner) => `<text:list-item>${inner}</text:list-item>`;

const styles = `<office:font-face-decls><style:font-face style:name="Liberation Mono" svg:font-family="'Liberation Mono'" style:font-pitch="fixed"/></office:font-face-decls><office:automatic-styles>
<style:style style:name="P1" style:family="paragraph" style:parent-style-name="Title"/>
<style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="T2" style:family="text"><style:text-properties fo:font-style="italic"/></style:style>
<style:style style:name="T3" style:family="text"><style:text-properties style:text-underline-style="solid"/></style:style>
<style:style style:name="T4" style:family="text"><style:text-properties style:font-name="Liberation Mono"/></style:style>
<text:list-style style:name="L1"><text:list-level-style-number text:level="1" text:start-value="3"/><text:list-level-style-bullet text:level="2"><style:text-properties style:font-name="OpenSymbol"/></text:list-level-style-bullet></text:list-style></office:automatic-styles>`;
const body = `<text:sequence-decls><text:sequence-decl text:name="Table"/></text:sequence-decls>
${p('Field guide', 'P1')}<text:h text:outline-level="1">Tides &amp; times</text:h><text:h text:outline-level="2">Reefs</text:h>
${p(`Plain ${span('bold', 'T1')} and ${span('italic', 'T2')}${span('under', 'T3')}${span('npm test', 'T4')} <text:a xlink:href="https://example.com/tides">the site</text:a><text:a xlink:href="javascript:alert(1)">bad</text:a>.<text:note text:id="ftn1" text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body>${p('Measured at noon.')}</text:note-body></text:note>`)}
<text:list text:style-name="L1">${item(`${p('First')}<text:list>${item(p('Nested'))}</text:list>`)}${item(p('Second'))}</text:list>
<table:table table:name="Depths"><table:table-column table:number-columns-repeated="2"/><table:table-header-rows><table:table-row>${cell('Name')}${cell('Depth')}</table:table-row></table:table-header-rows><table:table-row>${cell('Reef')}${cell('12')}</table:table-row></table:table>
${p('<draw:frame draw:name="Image1" svg:width="0.2646cm" svg:height="0.1323cm"><draw:image xlink:href="Pictures/map.png" xlink:type="simple"/><svg:title>Map</svg:title><svg:desc>A small map</svg:desc></draw:frame>')}`;
const stylesXml = `<?xml version="1.0"?><office:document-styles ${NS}><office:styles><style:style style:name="Title" style:family="paragraph"><style:text-properties fo:font-size="28pt"/></style:style></office:styles><office:master-styles><style:master-page style:name="Standard"><style:header>${p('Page header')}</style:header></style:master-page></office:master-styles></office:document-styles>`;
const metaXml = `<?xml version="1.0"?><office:document-meta ${NS}><office:meta><dc:title>Other title</dc:title><dc:creator>Ada Writer</dc:creator><meta:creation-date>2026-11-02T10:00:00</meta:creation-date><dc:date>2026-11-20T09:30:00</dc:date><meta:keyword>tides</meta:keyword><meta:keyword>reefs</meta:keyword></office:meta></office:document-meta>`;
const odt = (parts) => zip([{ name: 'mimetype', data: 'application/vnd.oasis.opendocument.text', store: true }, ...Object.entries(parts).map(([name, data]) => ({ name, data }))]);

test('import file.odt -o: title, headings, marks, a link, a footnote, a nested numbered list, a table and a picture come through to a valid doc', () => {
  const file = path.join(tmp, 'guide.odt');
  fs.writeFileSync(file, odt({ 'content.xml': content(body, styles), 'styles.xml': stylesXml, 'meta.xml': metaXml, 'Pictures/map.png': png }));
  const out = path.join(tmp, 'guide.json');
  const res = run(['import', file, '-o', out]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /odt_left_out at \/blocks: 1 × a link that is not http, https or mailto/);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Field guide');
  assert.equal(doc.meta.author, 'Ada Writer');
  assert.deepEqual(doc.meta.tags, ['tides', 'reefs']);
  assert.match(doc.meta.date, /^2026-11-02/);
  assert.deepEqual(doc.blocks.slice(0, 2), [
    { type: 'heading', level: 1, content: [text('Tides & times')] },
    { type: 'heading', level: 2, content: [text('Reefs')] },
  ]);
  assert.deepEqual(doc.blocks[2].content, [
    text('Plain '),
    { type: 'strong', children: [text('bold')] },
    text(' and '),
    { type: 'em', children: [text('italic')] },
    { type: 'underline', children: [text('under')] },
    { type: 'code', value: 'npm test' },
    text(' '),
    { type: 'link', href: 'https://example.com/tides', children: [text('the site')] },
    text('bad.[1]'),
  ]);
  assert.deepEqual(doc.blocks[3], {
    type: 'list',
    ordered: true,
    start: 3,
    items: [{ content: [text('First')], children: [{ type: 'list', items: [{ content: [text('Nested')] }] }] }, { content: [text('Second')] }],
  });
  assert.deepEqual(doc.blocks[4], { type: 'table', head: [[text('Name')], [text('Depth')]], rows: [[[text('Reef')], [text('12')]]] });
  assert.deepEqual(doc.blocks[5], { type: 'image', src: './guide-images/map.png', alt: 'A small map', width: 10, height: 5 });
  assert.deepEqual(doc.blocks[6], { type: 'footnote', notes: [{ text: 'Measured at noon.' }] });
  assert.equal(doc.blocks.length, 7);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'guide-images', 'map.png')), png);
  const v = run(['validate', out]);
  assert.equal(v.status, 0, v.stdout + v.stderr);
});

test('import file.odt: a zip with no content.xml is refused, exit 2; without -o it is a usage error', () => {
  const file = path.join(tmp, 'none.odt');
  fs.writeFileSync(file, zip([{ name: 'readme.txt', data: 'not a document' }]));
  const res = run(['import', file, '-o', path.join(tmp, 'none.json')]);
  assert.equal(res.status, 2);
  assert.match(res.stderr, /not an OpenDocument file/);
  assert.ok(!fs.existsSync(path.join(tmp, 'none.json')));
  assert.match(run(['import', file]).stderr, /needs -o/);
});

test('a zip bomb is refused by the zip reader\'s cap, within 1 s', () => {
  const bomb = odt({ 'content.xml': Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024, 0x20) });
  assert.match(underBudget(1000, () => readOdt(bomb)).error, /inflates past/);
});

test('a DOCTYPE is refused, never expanded, within 1 s; an undeclared entity stays as written', () => {
  const laughs = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol">${Array.from({ length: 9 }, (_, n) => `<!ENTITY lol${n + 1} "${`&lol${n || ''};`.repeat(10)}">`).join('')}]>`;
  const got = underBudget(1000, () => readOdt(odt({ 'content.xml': laughs + content(p('&lol9;')).replace(/^<\?xml[^>]*\?>/, '') })));
  assert.match(got.error, /^content\.xml: it has a DOCTYPE/);
  assert.deepEqual(readOdt(odt({ 'content.xml': content(p('&lol9;')) })).doc.blocks, [{ type: 'paragraph', content: [text('&lol9;')] }]);
});

test('lists nested 100,000 deep, under 100 KB zipped, are cut by the work meter under 1 s, never deeper than the doc allows', () => {
  const nest = (n) => `<text:list>${'<text:list-item><text:list>'.repeat(n)}${item(p('deep'))}${'</text:list></text:list-item>'.repeat(n)}</text:list>`;
  const bytes = odt({ 'content.xml': content(p('top') + nest(100_000)) });
  assert.ok(bytes.length < 100_000, `${bytes.length} bytes`);
  const got = underBudget(1000, () => readOdt(bytes, { limits: { budget: 2_000_000 } }));
  assert.equal(got.error, undefined);
  assert.deepEqual(got.notices.map((n) => n.code).sort(), ['import_work_spent', 'odt_left_out']);
  assert.deepEqual(got.doc.blocks, [{ type: 'paragraph', content: [text('top')] }]);
  const whole = underBudget(1000, () => readOdt(odt({ 'content.xml': content(nest(500)) })));
  const lists = [];
  for (let list = whole.doc.blocks[0]; list; list = list.items[0].children?.[0]) lists.push(list);
  assert.equal(lists.length, MAX_DEPTH - 1);
  assert.deepEqual(lists.at(-1).items, [{ content: [text('deep')] }]);
});

test('a tag holding a long run of name characters with no = after them reads its attributes in linear time', () => {
  // 100,000 letters and 50,000 a: pairs: each start inside the run was tried and scanned to its end, a square in its length.
  const junk = ` ${'a'.repeat(100_000)} ${'a:'.repeat(50_000)}`;
  const bytes = odt({ 'content.xml': content(p(`Plain <text:span text:style-name="T1"${junk}>bold</text:span>`), styles) });
  const got = underBudget(300, () => readOdt(bytes));
  assert.equal(got.error, undefined);
  assert.deepEqual(got.doc.blocks, [{ type: 'paragraph', content: [text('Plain '), { type: 'strong', children: [text('bold')] }] }]);
});
