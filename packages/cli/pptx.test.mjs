// SPDX-License-Identifier: Apache-2.0
// render --format pptx: a PowerPoint deck cut as the HTML slides are, a slide per top-level section after a
// title slide, with bullets, code, tables, pictures and speaker notes; every piece of doc text escaped; the
// same bytes on every run; no web image fetched and no file outside the doc's folder read.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toPptx } from './pptx.js';
import { unzip } from './zip.js';

const BIN = fileURLToPath(new URL('./bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-pptx-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const folder = path.join(tmp, 'talk');
fs.mkdirSync(folder);
fs.writeFileSync(path.join(folder, 'map.png'), PNG);
fs.writeFileSync(path.join(tmp, 'secret.png'), PNG);

// Synthetic: an intro and three h2 sections (a nested list, a code block, a table with a picture and notes).
const DOC = {
  title: 'Harbour <&> talk',
  blocks: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Tides ' }, { type: 'text', text: 'turn', marks: ['bold'] }, { type: 'text', text: ' <&> twice.' }] },
    { type: 'heading', level: 2, text: 'Boats' },
    { type: 'list', items: [{ text: 'Sail', children: [{ type: 'list', items: ['Jib'] }] }, 'Oar'] },
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'code', lang: 'sh', value: 'make tide\nmake moon' },
    { type: 'heading', level: 2, text: 'Map' },
    { type: 'table', head: ['Pier', 'Depth'], rows: [['North', '4 m']] },
    { type: 'image', src: 'map.png', alt: 'Harbour map' },
    { type: 'image', src: '../secret.png', alt: 'Kept out' },
    { type: 'image', src: 'https://example.com/far.png', alt: 'Far away' },
    { type: 'notes', items: [{ label: 'Say', text: 'Point at the north pier.' }] },
  ],
};
const parts = (bytes) => new Map(unzip(bytes).map((e) => [e.name, e.data]));
const text = (data) => data.toString('utf8');

test('a doc with an intro and three sections writes a title slide and a slide each, with titles, bullets, code, a table, a picture and notes', () => {
  const { data, notes } = toPptx(DOC, { base: folder });
  const p = parts(data);
  assert.equal(text(p.get('ppt/presentation.xml')).match(/<p:sldId /g).length, 4);
  const slide = (n) => text(p.get(`ppt/slides/slide${n}.xml`));
  assert.match(slide(1), /<p:ph type="title"\/>.*<a:t>Harbour &lt;&amp;&gt; talk<\/a:t>/);
  assert.match(slide(1), /<p:ph idx="1"\/>.*<a:rPr b="1"\/><a:t>turn<\/a:t>.*<a:t> &lt;&amp;&gt; twice.<\/a:t>/);
  assert.match(slide(2), /<a:t>Boats<\/a:t>/);
  assert.match(slide(2), /<a:pPr marL="342900" lvl="0" indent="-285750"><a:buChar char="•"\/><\/a:pPr><a:r><a:rPr\/><a:t>Sail<\/a:t>/);
  assert.match(slide(2), /lvl="1" indent="-285750"><a:buChar char="•"\/><\/a:pPr><a:r><a:rPr\/><a:t>Jib<\/a:t>/);
  assert.match(slide(3), /<a:latin typeface="Consolas"\/><\/a:rPr><a:t>make tide<\/a:t>.*<a:t>make moon<\/a:t>/);
  assert.match(slide(4), /<a:tbl><a:tblPr firstRow="1"\/>.*<a:rPr b="1"\/><a:t>Pier<\/a:t>.*<a:t>North<\/a:t>/);
  assert.match(slide(4), /<p:pic>.*descr="Harbour map".*<a:blip r:embed="rId2"\/>/);
  assert.match(text(p.get('ppt/slides/_rels/slide4.xml.rels')), /Target="\.\.\/media\/image1\.png"/);
  assert.ok(p.get('ppt/media/image1.png').equals(PNG), 'the picture is packed in as it is');
  assert.equal([...p.keys()].filter((name) => name.startsWith('ppt/media/')).length, 1, 'the image outside the folder and the web image are not packed');
  assert.match(text(p.get('ppt/notesSlides/notesSlide4.xml')), /<p:ph type="body" idx="1"\/>.*Point at the north pier\./);
  assert.doesNotMatch(slide(4), /north pier/, 'notes are not on the slide');
  assert.deepEqual(notes, [
    "image ../secret.png is outside the doc's folder, and is not read; its alt text is written",
    'image https://example.com/far.png is not a local file, and nothing is fetched; its alt text is written',
  ]);
  assert.match(slide(4), /<a:t>Kept out<\/a:t>.*<a:t>Far away<\/a:t>/);
});

test('two runs give the same bytes, and the file holds no date', () => {
  const [a, b] = [toPptx(DOC, { base: folder }).data, toPptx(structuredClone(DOC), { base: folder }).data];
  assert.ok(a.equals(b));
  assert.doesNotMatch(text(parts(a).get('docProps/core.xml')), /dcterms|created|modified/);
});

test('render --format pptx -o writes the deck and names the images left out on stderr', () => {
  const file = path.join(folder, 'talk.json');
  fs.writeFileSync(file, JSON.stringify(DOC));
  const out = path.join(tmp, 'talk.pptx');
  const r = spawnSync(process.execPath, [BIN, 'render', file, '--format', 'pptx', '-o', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /talk\.json: image \.\.\/secret\.png is outside the doc's folder/);
  assert.ok(fs.readFileSync(out).equals(toPptx(DOC, { base: folder }).data));
  assert.equal(spawnSync(process.execPath, [BIN, 'render', file, '--format', 'pptx'], { encoding: 'utf8' }).status, 2, '-o is needed');
});

test('a hostile doc is escaped in every part, and is written in under a second', () => {
  const bad = '<b x="1">&amp; \'q\' \u0000\u0007\ud800 ]]>';
  const blocks = [];
  for (let i = 0; i < 150; i++) {
    blocks.push(
      { type: 'heading', level: 2, text: `${bad}${i}` },
      { type: 'paragraph', content: [{ type: 'text', text: bad, marks: [{ type: 'link', attrs: { href: `https://e.org/?a="${bad}` } }] }] },
      { type: 'list', items: [bad, { text: bad, children: [{ type: 'list', items: [bad] }] }] },
      { type: 'code', value: bad },
      { type: 'table', head: [bad], rows: [[bad]] },
      { type: 'callout', tone: bad, title: bad, text: bad },
      { type: 'image', src: `data:image/png;base64,${PNG.toString('base64')}`, alt: bad },
      { type: 'notes', items: [{ label: bad, lead: bad, text: bad }] },
    );
  }
  const { data } = underBudget(1000, () => toPptx({ title: bad, blocks }, { files: false }));
  for (const [name, bytes] of parts(data)) {
    if (!/\.(xml|rels)$/.test(name)) continue;
    const xml = text(bytes);
    assert.doesNotMatch(xml, /[\x00-\x08\x0b\x0c\x0e-\x1f]|[\ud800-\udfff]/u, `${name}: a character XML cannot hold`);
    assert.doesNotMatch(xml, /&(?!(?:amp|lt|gt|quot);)/, `${name}: a bare &`);
    assert.doesNotMatch(xml.replace(/<[^<>]*>/g, ''), /[<>]/, `${name}: a < or > outside a tag`);
    assert.doesNotMatch(xml, /<b x=/, `${name}: doc text read as markup`);
  }
});

test('code holding a long run of blank lines is written in linear time, its blank lines kept and its closing ones cut', () => {
  const value = `tide${'\n'.repeat(80000)}moon\n\n\n`;
  const { data } = underBudget(400, () => toPptx({ title: 'Long code', blocks: [{ type: 'code', value }] }, { files: false }));
  const slide = text(parts(data).get('ppt/slides/slide1.xml'));
  assert.match(slide, /<a:t>tide<\/a:t><\/a:r><\/a:p>(?:<a:p\/>){79999}<a:p><a:pPr marL="0" indent="0"><a:buNone\/><\/a:pPr><a:r><a:rPr><a:latin typeface="Consolas"\/><\/a:rPr><a:t>moon<\/a:t><\/a:r><\/a:p><\/p:txBody>/);
});
