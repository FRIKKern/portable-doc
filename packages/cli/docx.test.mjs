import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { toPlainText } from '@portable-doc/text';
import { crc32 } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-docx-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The entries of a zip, by their local headers, inflated with node:zlib: Map name -> Buffer.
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

// Well-formed XML, as far as a tag-balance reader sees it: each open tag closed in order, no stray < or &.
function wellFormed(xml, name) {
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8" standalone="yes"\?>\n/, `${name}: XML declaration`);
  const body = xml.replace(/^<\?xml[^>]*\?>\s*/, '');
  const stack = [];
  const tag = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/g;
  let last = 0;
  for (const m of body.matchAll(tag)) {
    const text = body.slice(last, m.index);
    assert.doesNotMatch(text, /<|&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/, `${name}: stray < or & before ${m[0]}`);
    last = m.index + m[0].length;
    if (m[1]) assert.equal(stack.pop(), m[2], `${name}: </${m[2]}> closes another tag`);
    else if (!m[4]) stack.push(m[2]);
  }
  assert.doesNotMatch(body.slice(last), /</, `${name}: a tag the reader cannot parse`);
  assert.deepEqual(stack, [], `${name}: tags left open`);
}

// A PNG header the size reader takes: signature, then an IHDR chunk saying 800 x 400.
const png = Buffer.alloc(33);
Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
png.writeUInt32BE(13, 8);
png.write('IHDR', 12, 'latin1');
png.writeUInt32BE(800, 16);
png.writeUInt32BE(400, 20);

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const golden = (type) => JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'goldens', 'blocks', `${type}.golden.json`), 'utf8')).input;
const stat = golden('stat');
const guide = {
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 1, text: 'Tides' },
    { type: 'paragraph', content: [t('Read '), t('the tables', [{ type: 'bold' }]), t(' & the '), t('chart', [{ type: 'link', href: 'https://example.com/chart' }]), t('.')] },
    { type: 'heading', level: 2, text: 'Moorings' },
    { type: 'list', ordered: true, start: 3, items: [[t('Rope')], { content: [t('Fenders')], children: [{ type: 'list', items: [[t('Two of them')]] }] }] },
    golden('table'),
    { type: 'image', src: './img/map.png', alt: 'Map of the harbour' },
    { type: 'image', src: './img/gone.png', alt: 'A missing chart' },
    { type: 'code', language: 'sh', value: 'tide --at noon\n  --soon' },
    stat,
  ],
};
fs.mkdirSync(path.join(tmp, 'img'));
fs.writeFileSync(path.join(tmp, 'img', 'map.png'), png);
const file = path.join(tmp, 'guide.json');
fs.writeFileSync(file, JSON.stringify(guide));

test('render --format docx writes a Word package: heading styles, numbered lists, a table, links and a packed image', () => {
  const out = path.join(tmp, 'guide.docx');
  const r = run(['render', file, '--format', 'docx', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /image \.\/img\/gone\.png is not there; written as its alt text/);
  const parts = unzip(fs.readFileSync(out));
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml', 'word/numbering.xml']) assert.ok(parts.has(name), name);
  for (const [name, data] of parts) if (/\.(xml|rels)$/.test(name)) wellFormed(data.toString('utf8'), name);
  const doc = parts.get('word/document.xml').toString('utf8');
  const rels = parts.get('word/_rels/document.xml.rels').toString('utf8');

  assert.match(doc, /<w:pStyle w:val="Title"\/><\/w:pPr><w:r><w:t xml:space="preserve">Harbour guide</);
  assert.match(doc, /<w:pStyle w:val="Heading1"\/><\/w:pPr><w:r><w:t xml:space="preserve">Tides</);
  assert.match(doc, /<w:pStyle w:val="Heading2"\/><\/w:pPr><w:r><w:t xml:space="preserve">Moorings</);
  assert.match(doc, /<w:b\/><\/w:rPr><w:t xml:space="preserve">the tables</);
  assert.match(doc, / &amp; the /);

  // A link is a hyperlink whose relationship is the external address.
  const link = doc.match(/<w:hyperlink r:id="(rId\d+)"[^>]*>.*?chart<\/w:t>/);
  assert.ok(link, 'the chart link is a w:hyperlink');
  assert.match(rels, new RegExp(`Id="${link[1]}" Type="[^"]*/hyperlink" Target="https://example.com/chart" TargetMode="External"`));

  // Each list item is numbered; the ordered list starts at 3, its nested bullets one level in.
  const items = [...doc.matchAll(/<w:numPr><w:ilvl w:val="(\d)"\/><w:numId w:val="(\d+)"\/><\/w:numPr>/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.equal(items.length, 3);
  assert.deepEqual(items.map(([lvl]) => lvl), [0, 0, 1]);
  assert.equal(items[2][1], 1, 'bullets use the bullet numbering');
  const numbering = parts.get('word/numbering.xml').toString('utf8');
  assert.match(numbering, new RegExp(`<w:num w:numId="${items[0][1]}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"/>`));
  assert.match(numbering, /<w:abstractNum w:abstractNumId="1">.*<w:numFmt w:val="decimal"\/>/);

  // The table, its header row repeated on each page.
  assert.match(doc, /<w:tbl>.*<w:tr><w:trPr><w:tblHeader\/><\/w:trPr>.*Surface.*<\/w:tbl>/);
  assert.equal(doc.match(/<w:tr>/g).length, 3);

  // The image is packed at its own size, cut to the page's width (624 px of 9525 EMU); the missing one is its alt text.
  assert.deepEqual(parts.get('word/media/image-1.png'), png);
  const blip = doc.match(/<a:blip r:embed="(rId\d+)"\/>/);
  assert.ok(blip, 'a picture in the doc');
  assert.match(rels, new RegExp(`Id="${blip[1]}" Type="[^"]*/image" Target="media/image-1.png"/>`));
  assert.match(doc, /<wp:extent cx="5943600" cy="2971800"\/>/);
  assert.match(doc, /descr="Map of the harbour"/);
  assert.match(doc, /<w:t xml:space="preserve">A missing chart<\/w:t>/);
  assert.match(parts.get('[Content_Types].xml').toString('utf8'), /<Default Extension="png" ContentType="image\/png"\/>/);

  // A code block in the monospace style, its lines kept; a block docx has no form for, as its plain text.
  assert.match(doc, /<w:pStyle w:val="Code"\/><\/w:pPr><w:r><w:t xml:space="preserve">tide --at noon<\/w:t><w:br\/><w:t xml:space="preserve">  --soon</);
  const words = toPlainText([stat]).trim().split('\n')[0].trim();
  assert.ok(words !== '' && doc.includes(words.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])), `the stat block's text: ${words}`);

  // Word's own heading styles, each at its outline level, so the navigation pane sees them.
  const styles = parts.get('word/styles.xml').toString('utf8');
  assert.match(styles, /<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"\/>/);
  for (let n = 1; n <= 6; n++) assert.match(styles, new RegExp(`w:styleId="Heading${n}"><w:name w:val="heading ${n}"/>.*?<w:outlineLvl w:val="${n - 1}"/>`));
});

test('render --format docx needs -o, and keeps to --section', () => {
  for (const args of [[], ['-o', '-']]) {
    const r = run(['render', file, '--format', 'docx', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--format docx writes a file; give it with -o <out\.docx>/);
  }
  const out = path.join(tmp, 'moorings.docx');
  const r = run(['render', file, '--format', 'docx', '--section', 'moorings', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const doc = unzip(fs.readFileSync(out)).get('word/document.xml').toString('utf8');
  assert.match(doc, />Moorings</);
  assert.doesNotMatch(doc, />Tides</);
});
