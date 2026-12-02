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
    const crc = bytes.readUInt32LE(at + 14);
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const name = bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8');
    const data = method === 8 ? zlib.inflateRawSync(bytes.subarray(start, start + size)) : bytes.subarray(start, start + size);
    assert.equal(crc32(data), crc, `${name}: CRC32`);
    out.set(name, data);
    at = start + size;
  }
  return out;
}

// Well-formed XML, as far as a tag-balance reader sees it: one root, each open tag closed in order, no stray < or &.
function wellFormed(xml, name) {
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8" standalone="yes"\?>\n/, `${name}: XML declaration`);
  const body = xml.replace(/^<\?xml[^>]*\?>\s*/, '');
  const stack = [];
  const tag = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/g;
  let last = 0;
  let roots = 0;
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

const u32be = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const png = (w, h) => Buffer.from([0x89, ...ascii('PNG\r\n\x1a\n'), ...u32be(13), ...ascii('IHDR'), ...u32be(w), ...u32be(h), 8, 6, 0, 0, 0, 0, 0, 0, 0]);
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });

const guide = {
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Berths' },
    {
      type: 'paragraph',
      content: [
        text('See '),
        text('the map', [{ type: 'link', href: 'https://example.com/map' }]),
        text(', '),
        text('a script', [{ type: 'link', href: 'javascript:alert(1)' }]),
        text(', '),
        text('bold', [{ type: 'bold' }]),
        text(' and '),
        text('tide --now', [{ type: 'code' }]),
        text(' for ships & boats.'),
      ],
    },
    { type: 'list', ordered: true, start: 3, items: [{ content: [text('Moor')], children: [{ type: 'list', items: ['Bow line'] }] }, 'Pay'] },
    { type: 'table', head: [[text('Berth')], [text('Depth')]], rows: [[[text('A1')], [text('4 m')]]] },
    { type: 'code', value: 'tide --now\n\tlow' },
    { type: 'image', src: './map.png', alt: 'Map' },
    { type: 'image', src: './small.png', alt: 'Small', width: 120, height: 80 },
    { type: 'image', src: './gone.png', alt: 'Gone' },
    { type: 'eyebrow', text: 'Dispatches' },
  ],
};

test('render --format docx writes a Word package whose parts parse, with heading styles, numbering, a table, links and images', () => {
  const doc = path.join(tmp, 'guide.json');
  fs.writeFileSync(doc, JSON.stringify(guide));
  fs.writeFileSync(path.join(tmp, 'map.png'), png(1200, 600));
  fs.writeFileSync(path.join(tmp, 'small.png'), png(10, 10));
  const out = path.join(tmp, 'guide.docx');
  const r = run(['render', doc, '--format', 'docx', '-o', out, '--force']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /image \.\/gone\.png is not there/);
  const parts = unzip(fs.readFileSync(out));
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml', 'word/numbering.xml']) {
    assert.ok(parts.has(name), `missing ${name}`);
    wellFormed(parts.get(name).toString('utf8'), name);
  }
  const xml = parts.get('word/document.xml').toString('utf8');
  const rels = parts.get('word/_rels/document.xml.rels').toString('utf8');
  const styles = parts.get('word/styles.xml').toString('utf8');
  const numbering = parts.get('word/numbering.xml').toString('utf8');

  assert.match(xml, /<w:pStyle w:val="Title"\/><\/w:pPr><w:r><w:t xml:space="preserve">Harbour guide<\/w:t>/);
  assert.match(xml, /<w:pStyle w:val="Heading2"\/><\/w:pPr><w:r><w:t xml:space="preserve">Berths<\/w:t>/);
  for (let i = 1; i <= 6; i++) assert.match(styles, new RegExp(`w:styleId="Heading${i}"><w:name w:val="heading ${i}"/>.*?<w:outlineLvl w:val="${i - 1}"/>`));

  // Links: an http address is a relationship and a w:hyperlink; javascript: stays words.
  const link = rels.match(/Id="(rId\d+)" Type="[^"]+\/hyperlink" Target="https:\/\/example\.com\/map" TargetMode="External"/);
  assert.ok(link, rels);
  assert.match(xml, new RegExp(`<w:hyperlink r:id="${link[1]}"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t xml:space="preserve">the map</w:t>`));
  assert.doesNotMatch(rels, /javascript/);
  assert.match(xml, /<w:r><w:t xml:space="preserve">a script<\/w:t><\/w:r>/);
  assert.match(xml, /<w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">bold<\/w:t>/);
  assert.match(xml, /<w:rStyle w:val="CodeChar"\/><\/w:rPr><w:t xml:space="preserve">tide --now<\/w:t>/);
  assert.match(xml, /ships &amp; boats\./);

  // Lists: each item a numPr; the ordered list keeps its start, the nested one sits a level down.
  const items = [...xml.matchAll(/<w:numPr><w:ilvl w:val="(\d)"\/><w:numId w:val="(\d+)"\/><\/w:numPr><\/w:pPr><w:r><w:t xml:space="preserve">([^<]*)</g)].map((m) => [m[3], m[1], m[2]]);
  assert.deepEqual(items, [['Moor', '0', '1'], ['Bow line', '1', '2'], ['Pay', '0', '1']]);
  assert.match(numbering, /<w:num w:numId="1"><w:abstractNumId w:val="1"\/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"\/>/);
  assert.match(numbering, /<w:num w:numId="2"><w:abstractNumId w:val="0"\/><w:lvlOverride w:ilvl="1">/);

  // The table: a w:tbl, its header row repeated on each page.
  assert.match(xml, /<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"\/>.*?<w:tr><w:trPr><w:tblHeader\/><\/w:trPr>.*?Berth.*?Depth.*?<\/w:tr><w:tr><w:tc>.*?A1.*?4 m.*?<\/w:tbl>/);

  // Code keeps its lines and tabs in the monospace style.
  assert.match(xml, /<w:pStyle w:val="Code"\/><\/w:pPr><w:r><w:t xml:space="preserve">tide --now<\/w:t><w:br\/><w:tab\/><w:t xml:space="preserve">low<\/w:t>/);
  assert.match(styles, /w:styleId="Code">.*?<w:rFonts w:ascii="Consolas"/);

  // Images: embedded, sized from the file and held to the page width (1200x600 -> 600x300 px), or from the block.
  assert.ok(parts.has('word/media/image1.png') && parts.has('word/media/image2.png'));
  assert.ok(!parts.has('word/media/image3.png'));
  const image = rels.match(/Id="(rId\d+)" Type="[^"]+\/image" Target="media\/image1\.png"\/>/);
  assert.ok(image, rels);
  assert.match(xml, new RegExp(`<wp:extent cx="${600 * 9525}" cy="${300 * 9525}"/><wp:docPr id="1" name="Picture 1" descr="Map"/>.*?<a:blip r:embed="${image[1]}"/>`));
  assert.match(xml, new RegExp(`<wp:extent cx="${120 * 9525}" cy="${80 * 9525}"/>`));
  assert.match(xml, /<w:t xml:space="preserve">Gone<\/w:t>/);

  // A block Word has no form for writes its plain text.
  assert.match(xml, /<w:t xml:space="preserve">Dispatches<\/w:t>/);
});

test('render --format docx needs -o, and --section cuts it as for other formats', () => {
  const doc = path.join(tmp, 'guide.json');
  fs.writeFileSync(doc, JSON.stringify(guide));
  for (const args of [[], ['-o', '-']]) {
    const r = run(['render', doc, '--format', 'docx', ...args]);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /--format docx writes a binary file; give it with -o <out\.docx>/);
    assert.equal(r.stdout, '');
  }
  const out = path.join(tmp, 'section.docx');
  const r = run(['render', doc, '--format', 'docx', '--section', 'berths', '-o', out, '--force']);
  assert.equal(r.status, 0, r.stderr);
  const xml = unzip(fs.readFileSync(out)).get('word/document.xml').toString('utf8');
  assert.match(xml, /Berths/);
  assert.match(xml, /Harbour guide/);
});
