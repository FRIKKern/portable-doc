import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { crc32 } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-docx-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The entries of a zip, by name, read by their local headers and inflated with node:zlib.
function unzip(bytes) {
  const out = new Map();
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const method = bytes.readUInt16LE(at + 8);
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const name = bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8');
    const body = bytes.subarray(start, start + size);
    const data = method === 8 ? zlib.inflateRawSync(body) : body;
    assert.equal(crc32(data), bytes.readUInt32LE(at + 14), `${name}: CRC32`);
    out.set(name, data);
    at = start + size;
  }
  assert.equal(bytes.readUInt32LE(at), 0x02014b50, 'the central directory follows the entries');
  return out;
}

// Well-formed XML, as far as a tag-balance reader sees it: one root, each open tag closed in order, no stray < or &.
function wellFormed(xml, name) {
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8" standalone="yes"\?>\n/, `${name}: XML declaration`);
  const body = xml.replace(/^<\?xml[^>]*\?>\s*/, '');
  const stack = [];
  let roots = 0;
  const tag = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/g;
  let last = 0;
  for (const m of body.matchAll(tag)) {
    const text = body.slice(last, m.index);
    assert.doesNotMatch(text, /<|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/, `${name}: stray < or & before ${m[0]}`);
    if (!stack.length) assert.equal(text.trim(), '', `${name}: text outside the root`);
    last = m.index + m[0].length;
    if (!m[1] && !stack.length) roots++;
    if (m[1]) assert.equal(stack.pop(), m[2], `${name}: </${m[2]}> closes another tag`);
    else if (!m[4]) stack.push(m[2]);
  }
  assert.equal(body.slice(last).trim(), '', `${name}: a tag the reader cannot parse, or text after the root`);
  assert.deepEqual(stack, [], `${name}: tags left open`);
  assert.equal(roots, 1, `${name}: one root element`);
}

// The first 24 bytes of a PNG, 40 by 20: enough for its size to be read and the bytes embedded.
const png = Buffer.alloc(33);
Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(png);
png.write('IHDR', 12, 'latin1');
png.writeUInt32BE(40, 16);
png.writeUInt32BE(20, 20);

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const doc = {
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 1, text: 'Tides & moorings' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', content: [text('bold', ['bold']), text(' '), text('slanted', ['italic']), text(' '), text('gone', ['strike']), text(' '), text('npm i', ['code']), text(' '), text('the docs', [{ type: 'link', href: 'https://example.com/docs?a=1&b=2' }]), text(' '), text('not a link', [{ type: 'link', href: 'javascript:alert(1)' }])] },
    { type: 'list', items: [{ content: [text('first')] }, { content: [text('second')], children: [{ type: 'list', ordered: true, start: 3, items: [{ content: [text('third')] }] }] }] },
    { type: 'list', ordered: true, start: 5, items: [{ content: [text('fifth')] }] },
    { type: 'table', head: ['Name', 'Role'], rows: [['Ada', 'Engineer'], ['Grace', 'Admiral']] },
    { type: 'code', lang: 'sh', value: 'npm i\nnpm test\n' },
    { type: 'image', src: './img/dot.png', alt: 'A dot' },
    { type: 'image', src: 'https://example.com/boat.png', alt: 'Boat' },
    { type: 'callout', tone: 'info', title: 'Note', content: [text('Bring rope')] },
  ],
};

test('render --format docx writes a Word package: heading styles, numbered lists, a table, link relationships, an embedded image', () => {
  fs.mkdirSync(path.join(tmp, 'img'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'img', 'dot.png'), png);
  const file = path.join(tmp, 'guide.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const out = path.join(tmp, 'guide.docx');
  const r = run(['render', file, '--format', 'docx', '--force', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const parts = unzip(fs.readFileSync(out));
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml', 'word/numbering.xml']) {
    assert.ok(parts.has(name), name);
    wellFormed(parts.get(name).toString('utf8'), name);
  }
  const xml = parts.get('word/document.xml').toString('utf8');
  const rels = parts.get('word/_rels/document.xml.rels').toString('utf8');
  const styles = parts.get('word/styles.xml').toString('utf8');
  const numbering = parts.get('word/numbering.xml').toString('utf8');

  assert.match(xml, /<w:pStyle w:val="Title"\/><\/w:pPr><w:r><w:t xml:space="preserve">Harbour guide<\/w:t>/);
  assert.match(xml, /<w:pStyle w:val="Heading1"\/><\/w:pPr><w:r><w:t xml:space="preserve">Tides &amp; moorings<\/w:t>/);
  assert.match(xml, /<w:pStyle w:val="Heading2"\/><\/w:pPr><w:r><w:t xml:space="preserve">Install<\/w:t>/);
  for (let n = 1; n <= 6; n++) assert.match(styles, new RegExp(`w:styleId="Heading${n}"><w:name w:val="heading ${n}"/>.*?<w:outlineLvl w:val="${n - 1}"/>`));

  assert.match(xml, /<w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">bold</);
  assert.match(xml, /<w:rPr><w:i\/><\/w:rPr><w:t xml:space="preserve">slanted</);
  assert.match(xml, /<w:rPr><w:strike\/><\/w:rPr><w:t xml:space="preserve">gone</);
  assert.match(xml, /<w:rStyle w:val="CodeChar"\/><\/w:rPr><w:t xml:space="preserve">npm i</);

  const link = xml.match(/<w:hyperlink r:id="(rId\d+)"[^>]*><w:r><w:rPr><w:rStyle w:val="Hyperlink"\/><\/w:rPr><w:t xml:space="preserve">the docs</);
  assert.ok(link, 'the docs link is a hyperlink');
  assert.match(rels, new RegExp(`<Relationship Id="${link[1]}" Type="[^"]+/hyperlink" Target="https://example.com/docs\\?a=1&amp;b=2" TargetMode="External"/>`));
  assert.doesNotMatch(rels, /javascript/);
  assert.match(xml, /<w:r><w:t xml:space="preserve">not a link<\/w:t><\/w:r>/);

  const items = [...xml.matchAll(/<w:numPr><w:ilvl w:val="(\d)"\/><w:numId w:val="(\d+)"\/><\/w:numPr><\/w:pPr><w:r><w:t xml:space="preserve">(\w+)</g)].map((m) => [m[3], Number(m[1]), m[2]]);
  assert.deepEqual(items.map(([t, l]) => [t, l]), [['first', 0], ['second', 0], ['third', 1], ['fifth', 0]]);
  const num = (id) => numbering.match(new RegExp(`<w:num w:numId="${id}">(.*?)</w:num>`))[1];
  assert.match(num(items[0][2]), /^<w:abstractNumId w:val="0"\/>$/, 'a bullet list');
  assert.match(num(items[2][2]), /<w:abstractNumId w:val="1"\/><w:lvlOverride w:ilvl="1"><w:startOverride w:val="3"\/>/, 'the nested list counts from 3');
  assert.match(num(items[3][2]), /<w:lvlOverride w:ilvl="0"><w:startOverride w:val="5"\/>/, 'the ordered list counts from 5');

  const tbl = xml.match(/<w:tbl>.*?<\/w:tbl>/)?.[0];
  assert.ok(tbl, 'a w:tbl');
  assert.match(tbl, /^<w:tbl><w:tblPr>.*?<w:tblGrid><w:gridCol w:w="\d+"\/><w:gridCol w:w="\d+"\/><\/w:tblGrid><w:tr><w:trPr><w:tblHeader\/><\/w:trPr><w:tc>.*?Name/);
  assert.equal(tbl.match(/<w:tr>/g).length, 3);
  assert.equal(tbl.match(/<w:tblHeader\/>/g).length, 1);

  assert.match(xml, /<w:pStyle w:val="Code"\/><\/w:pPr><w:r><w:t xml:space="preserve">npm i<\/w:t><w:br\/><w:t xml:space="preserve">npm test<\/w:t><\/w:r>/);
  assert.match(styles, /w:styleId="Code">.*?<w:rFonts w:ascii="Consolas"/);

  assert.deepEqual(parts.get('word/media/image1.png'), png);
  const image = rels.match(/<Relationship Id="(rId\d+)" Type="[^"]+\/image" Target="media\/image1\.png"\/>/);
  assert.ok(image, 'an image relationship');
  assert.match(xml, new RegExp(`<wp:extent cx="${40 * 9525}" cy="${20 * 9525}"/><wp:docPr id="1" name="Picture 1" descr="A dot"/>.*?<a:blip r:embed="${image[1]}"/>`));
  assert.match(parts.get('[Content_Types].xml').toString('utf8'), /<Default Extension="png" ContentType="image\/png"\/>/);
  assert.match(xml, /<w:rStyle w:val="Hyperlink"\/><\/w:rPr><w:t xml:space="preserve">Boat</, 'a web image is a link with its alt text');
  assert.match(xml, /<w:t xml:space="preserve">Bring rope</);
});

test('render --format docx needs -o, and --section cuts the doc as for other formats', () => {
  fs.mkdirSync(path.join(tmp, 'two'), { recursive: true });
  const file = path.join(tmp, 'two', 'cut.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  for (const args of [[], ['-o', '-']]) {
    const r = run(['render', file, '--format', 'docx', '--force', ...args]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--format docx writes a binary file; give it with -o <out\.docx>/);
    assert.equal(r.stdout, '');
  }
  const out = path.join(tmp, 'cut.docx');
  const r = run(['render', file, '--format', 'docx', '--force', '--section', 'install', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const xml = unzip(fs.readFileSync(out)).get('word/document.xml').toString('utf8');
  assert.match(xml, /Install/);
  assert.doesNotMatch(xml, /Tides/);
  assert.match(r.stderr, /image \.\/img\/dot\.png is not there; written as its alt text/);
  assert.match(xml, /<w:rPr><w:i\/><\/w:rPr><w:t xml:space="preserve">A dot</);
});
