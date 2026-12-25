// SPDX-License-Identifier: Apache-2.0
// render --format odt: an OpenDocument Text file, its mimetype first and stored, with text:h at outline levels, lists,
// a table with a header row, safe links, footnotes at their markers and a packed-in picture; every piece of doc text
// escaped; the same bytes on every run; no web image fetched and no file outside the doc's folder read; the .odt
// importer reads it back.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readOdt } from './odt-import.js';
import { toOdt } from './odt.js';
import { unzip } from './zip.js';

const BIN = fileURLToPath(new URL('./bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-odt-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const folder = path.join(tmp, 'guide');
fs.mkdirSync(folder);
fs.writeFileSync(path.join(folder, 'map.png'), PNG);
fs.writeFileSync(path.join(tmp, 'secret.png'), PNG);

// Synthetic: a title, two heading levels, a nested list, a checklist, a table, links, a callout, code, images and a footnote.
const DOC = {
  title: 'Harbour <&> guide',
  meta: { author: 'Port office', date: '2026-05-01', lang: 'en' },
  blocks: [
    { type: 'heading', level: 1, text: 'Tides' },
    { type: 'paragraph', content: [{ type: 'text', text: 'Tides ' }, { type: 'text', text: 'turn', marks: ['bold'] }, { type: 'text', text: ' <&> twice[1].' }] },
    { type: 'heading', level: 2, text: 'Boats' },
    { type: 'list', items: [{ text: 'Sail', children: [{ type: 'list', ordered: true, items: ['Jib'] }] }, 'Oar'] },
    { type: 'list', task: true, items: [{ text: 'Pack', checked: true }, { text: 'Row' }] },
    { type: 'table', head: ['Pier', 'Depth'], rows: [['North', '4 m']] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Charts', marks: [{ type: 'link', attrs: { href: 'https://example.com/charts?a=1&b=2' } }] }, { type: 'text', text: ' and ' }, { type: 'text', text: 'more', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] },
    { type: 'callout', tone: 'warning', text: 'Mind the rocks.' },
    { type: 'code', lang: 'sh', value: 'make  tide' },
    { type: 'image', src: 'map.png', alt: 'Harbour map' },
    { type: 'image', src: '../secret.png', alt: 'Kept out' },
    { type: 'image', src: 'https://example.com/far.png', alt: 'Far away' },
    { type: 'footnote', notes: [{ text: 'High water at noon.' }] },
  ],
};
const MIME = 'application/vnd.oasis.opendocument.text';
const parts = (bytes) => new Map(unzip(bytes).map((e) => [e.name, e.data.toString('utf8')]));

test('a doc writes an .odt: mimetype first and stored, headings at outline levels, lists, a table, links, a note and a picture', () => {
  const { data, notes } = toOdt(DOC, { base: folder });
  assert.equal(data.readUInt32LE(0), 0x04034b50);
  assert.equal(data.readUInt16LE(8), 0, 'the mimetype is stored, not deflated');
  assert.equal(data.subarray(30, 38).toString(), 'mimetype', 'the mimetype is the first entry');
  assert.equal(data.subarray(38, 38 + MIME.length).toString(), MIME);
  const p = parts(data);
  assert.deepEqual([...p.keys()], ['mimetype', 'META-INF/manifest.xml', 'content.xml', 'styles.xml', 'meta.xml', 'Pictures/image1.png']);
  const content = p.get('content.xml');
  assert.match(content, /<text:p text:style-name="Title">Harbour &lt;&amp;&gt; guide<\/text:p>/);
  assert.match(content, /<text:h text:style-name="Heading_20_1" text:outline-level="1">Tides<\/text:h>/);
  assert.match(content, /<text:h text:style-name="Heading_20_2" text:outline-level="2">Boats<\/text:h>/);
  assert.match(content, /<text:span text:style-name="Strong">turn<\/text:span>.*&lt;&amp;&gt; twice<text:note text:id="ftn1" text:note-class="footnote"><text:note-citation>1<\/text:note-citation><text:note-body><text:p text:style-name="Footnote">High water at noon\.<\/text:p><\/text:note-body><\/text:note>\./);
  assert.equal(content.match(/High water/g).length, 1, 'a placed note is not written again at the end');
  assert.match(content, /<text:list text:style-name="Bullets"><text:list-item><text:p text:style-name="List_20_Contents">Sail<\/text:p><text:list text:style-name="Numbers"><text:list-item><text:p text:style-name="List_20_Contents">Jib<\/text:p><\/text:list-item><\/text:list><\/text:list-item><text:list-item><text:p text:style-name="List_20_Contents">Oar<\/text:p>/);
  assert.match(content, />☒ Pack<\/text:p>.*>☐ Row<\/text:p>/);
  assert.match(content, /<table:table table:name="Table1"><table:table-column table:number-columns-repeated="2"\/><table:table-header-rows><table:table-row>.*Pier.*Depth.*<\/table:table-row><\/table:table-header-rows><table:table-row>.*North.*4 m.*<\/table:table-row><\/table:table>/);
  assert.match(content, /<text:a xlink:type="simple" xlink:href="https:\/\/example\.com\/charts\?a=1&amp;b=2" text:style-name="Internet_20_link">Charts<\/text:a>/);
  assert.doesNotMatch(content, /javascript/, 'an unsafe address is no link');
  assert.match(content, /<text:p text:style-name="Quotations"><text:span text:style-name="Strong">Warning<\/text:span><text:line-break\/>Mind the rocks\.<\/text:p>/);
  assert.match(content, /<text:p text:style-name="Code"><text:span text:style-name="Source_20_Text">make <text:s text:c="1"\/>tide<\/text:span><\/text:p>/);
  assert.match(content, /<draw:frame draw:name="Image1" text:anchor-type="as-char" svg:width="0\.026cm" svg:height="0\.026cm" draw:z-index="0"><draw:image xlink:href="Pictures\/image1\.png" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"\/><svg:desc>Harbour map<\/svg:desc><\/draw:frame>/);
  assert.match(content, />Kept out<\/text:p>.*<text:a xlink:type="simple" xlink:href="https:\/\/example\.com\/far\.png" text:style-name="Internet_20_link">Far away<\/text:a>/);
  assert.ok(unzip(data).find((e) => e.name === 'Pictures/image1.png').data.equals(PNG), 'the picture is packed in as it is');
  assert.match(p.get('META-INF/manifest.xml'), /manifest:full-path="\/" manifest:version="1\.3" manifest:media-type="application\/vnd\.oasis\.opendocument\.text".*manifest:full-path="content\.xml".*manifest:full-path="Pictures\/image1\.png" manifest:media-type="image\/png"/);
  const styles = p.get('styles.xml');
  for (const name of ['Title', 'Heading_20_1', 'Heading_20_6', 'Quotations', 'Code']) assert.match(styles, new RegExp(`<style:style style:name="${name}"`), name);
  assert.match(styles, /style:name="Heading_20_3" style:display-name="Heading 3" style:family="paragraph" style:default-outline-level="3"/);
  assert.match(styles, /<text:list-style style:name="Bullets".*<text:list-style style:name="Numbers"/);
  assert.match(p.get('meta.xml'), /<dc:title>Harbour &lt;&amp;&gt; guide<\/dc:title><dc:creator>Port office<\/dc:creator>.*<dc:date>2026-05-01T00:00:00<\/dc:date><dc:language>en<\/dc:language>/);
  assert.deepEqual(notes, [
    "image ../secret.png is outside the doc's folder, and is not read; its alt text is written",
    'image https://example.com/far.png is not a local file, and nothing is fetched; its alt text is written',
  ]);
});

test('two runs give the same bytes, and meta.xml holds no clock', () => {
  const [a, b] = [toOdt(DOC, { base: folder }).data, toOdt(structuredClone(DOC), { base: folder }).data];
  assert.ok(a.equals(b));
  assert.doesNotMatch(parts(a).get('meta.xml'), /creation-date|editing-duration|print-date/);
  const { data, notes } = toOdt(DOC, { files: false });
  assert.ok(!parts(data).has('Pictures/image1.png'), 'with no files read, the local picture is its alt text');
  assert.match(notes[0], /^image map\.png is a local file, and no file is read here/);
});

test('the .odt importer reads it back: title, meta, headings, the nested list, the table, the link, the picture and the note', () => {
  const { doc, notices, pictures } = readOdt(toOdt(DOC, { base: folder }).data, { stem: 'guide' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Harbour <&> guide');
  assert.deepEqual(doc.meta, { author: 'Port office', lang: 'en', date: '2026-05-01T00:00:00' });
  const blocks = doc.blocks;
  const words = (nodes) => (Array.isArray(nodes) ? nodes.map(words).join('') : nodes.value ?? words(nodes.children ?? nodes.content ?? []));
  assert.deepEqual(blocks.filter((b) => b.type === 'heading').map((b) => [b.level, words(b.content)]), [[1, 'Tides'], [2, 'Boats']]);
  assert.equal(words(blocks[1].content), 'Tides turn <&> twice[1].');
  const [list] = blocks.filter((b) => b.type === 'list');
  assert.deepEqual([words(list.items[0].content), list.items[0].children[0].ordered, words(list.items[0].children[0].items[0].content), words(list.items[1].content)], ['Sail', true, 'Jib', 'Oar']);
  const table = blocks.find((b) => b.type === 'table');
  assert.deepEqual([table.head.map(words), table.rows.map((r) => r.map(words))], [['Pier', 'Depth'], [['North', '4 m']]]);
  assert.ok(JSON.stringify(blocks).includes('"href":"https://example.com/charts?a=1&b=2"'));
  assert.deepEqual(blocks.filter((b) => b.type === 'image' && b.src.startsWith('./')).map((b) => [b.src, b.alt]), [['./guide-images/image1.png', 'Harbour map']]);
  assert.ok(pictures[0].data.equals(PNG));
  assert.deepEqual(blocks.at(-1), { type: 'footnote', notes: [{ text: 'High water at noon.' }] });
});

// The words a reader sees in each paragraph: text:s is its spaces, a tag nothing.
const seen = (xml) => [...xml.matchAll(/<text:p [^>]*>(.*?)<\/text:p>/g)].map((m) => m[1].replace(/<text:s text:c="(\d+)"\/>/g, (_, n) => ' '.repeat(Number(n))).replace(/<[^>]*>/g, ''));

test('a piece of text that is only a space stays: bold, a space, italic are two words, as are a bold word and a link', () => {
  const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
  const link = { type: 'link', href: 'https://example.com', children: [t('link')] };
  const blocks = [
    { type: 'paragraph', content: [t('bold', 'strong'), t(' '), t('italic', 'em')] },
    { type: 'paragraph', content: [{ type: 'strong', children: [t('bold')] }, t(' '), link, t(' end')] },
    { type: 'paragraph', content: [{ type: 'text', text: 'old' }, { type: 'text', text: ' ' }, { type: 'text', text: 'name' }] },
    { type: 'paragraph', content: [t('a'), { type: 'code', value: ' ' }, t('b')] },
    { type: 'list', items: [{ content: [t('bold', 'strong'), t(' '), t('italic', 'em')] }] },
    { type: 'table', rows: [[[t('bold', 'strong'), t('  '), t('italic', 'em')]]] },
  ];
  const { data } = toOdt({ blocks }, { files: false });
  assert.deepEqual(seen(parts(data).get('content.xml')), ['bold italic', 'bold link end', 'old name', 'a b', 'bold italic', 'bold  italic']);
  assert.equal(readOdt(data).doc.blocks[0].content[1].value, ' ', 'and the .odt importer reads the space back');
});

test('render --format odt -o writes the file and names the images left out on stderr', () => {
  const file = path.join(folder, 'guide.json');
  fs.writeFileSync(file, JSON.stringify(DOC));
  const out = path.join(tmp, 'guide.odt');
  const r = spawnSync(process.execPath, [BIN, 'render', file, '--format', 'odt', '-o', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /guide\.json: image \.\.\/secret\.png is outside the doc's folder/);
  assert.ok(fs.readFileSync(out).equals(toOdt(DOC, { base: folder }).data));
  assert.equal(spawnSync(process.execPath, [BIN, 'render', file, '--format', 'odt'], { encoding: 'utf8' }).status, 2, '-o is needed');
});

test('a hostile doc is escaped in every part, and is written in under a second', () => {
  const bad = '<b x="1">&amp; \'q\' \u0000\u0007\ud800 ]]>';
  const blocks = [];
  for (let i = 0; i < 150; i++) {
    blocks.push(
      { type: 'heading', level: 2, text: `${bad}${i}` },
      { type: 'paragraph', content: [{ type: 'text', text: `${bad}[1]`, marks: [{ type: 'link', attrs: { href: `https://e.org/?a="${bad}` } }] }] },
      { type: 'list', task: true, items: [bad, { text: bad, checked: true, children: [{ type: 'list', items: [bad] }] }] },
      { type: 'code', value: bad },
      { type: 'table', head: [bad], rows: [[bad]] },
      { type: 'callout', tone: bad, title: bad, text: bad },
      { type: 'quote', text: bad, cite: bad },
      { type: 'image', src: `data:image/png;base64,${PNG.toString('base64')}`, alt: bad },
      { type: 'image', src: `https://e.org/${bad}.png`, alt: bad },
    );
  }
  blocks.push({ type: 'footnote', notes: [{ text: bad }, { text: bad }] });
  const { data } = underBudget(1000, () => toOdt({ title: bad, meta: { author: bad, date: bad, lang: bad }, blocks }, { files: false }));
  for (const [name, xml] of parts(data)) {
    if (!name.endsWith('.xml')) continue;
    assert.doesNotMatch(xml, /[\x00-\x08\x0b\x0c\x0e-\x1f]|[\ud800-\udfff]/u, `${name}: a character XML cannot hold`);
    assert.doesNotMatch(xml, /&(?!(?:amp|lt|gt|quot);)/, `${name}: a bare &`);
    assert.doesNotMatch(xml.replace(/<[^<>]*>/g, ''), /[<>]/, `${name}: a < or > outside a tag`);
    assert.doesNotMatch(xml, /<b x=/, `${name}: doc text read as markup`);
  }
});

test('code holding a long run of blank lines is written in linear time, its trailing line ends cut and the rest kept', () => {
  const run = '\n'.repeat(200_000);
  const { data } = underBudget(300, () => toOdt({ title: 'Gaps', blocks: [{ type: 'code', value: `a${run}b${run}` }] }, { files: false }));
  const xml = parts(data).get('content.xml');
  const code = xml.match(/<text:p text:style-name="Code">([\s\S]*?)<\/text:p>/)[1];
  const kept = '<text:line-break/>'.repeat(200_000);
  assert.equal(code, `<text:span text:style-name="Source_20_Text">a${kept}b</text:span>`, 'the inner run kept, the trailing one cut');
});
