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

// The entries of a zip, by their local headers, inflated with node:zlib: a Map of name to bytes.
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
  const body = xml.replace(/^<\?xml[^>]*\?>\s*/, '');
  const stack = [];
  const tag = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=>/]+\s*=\s*"[^"<]*")*)\s*(\/?)>/g;
  let last = 0;
  for (const m of body.matchAll(tag)) {
    assert.doesNotMatch(body.slice(last, m.index), /<|&(?!(?:amp|lt|gt|quot|apos|#\d+);)/, `${name}: stray < or & before ${m[0]}`);
    last = m.index + m[0].length;
    if (m[1]) assert.equal(stack.pop(), m[2], `${name}: </${m[2]}> closes another tag`);
    else if (!m[4]) stack.push(m[2]);
  }
  assert.doesNotMatch(body.slice(last), /</, `${name}: a tag the reader cannot parse`);
  assert.deepEqual(stack, [], `${name}: tags left open`);
}

// A PNG header 200 by 100 pixels: imageSize reads its IHDR.
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 0, 200, 0, 0, 0, 100, 8, 6, 0, 0, 0, 1, 2, 3, 4])]);
const text = (value) => [{ type: 'text', value }];
const guide = {
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 1, text: 'Tides' },
    { type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'text', value: 'the chart', marks: [{ type: 'link', href: 'https://example.com/tides' }] }, { type: 'text', value: ' & bring rope', marks: ['strong'] }] },
    { type: 'list', ordered: true, start: 3, items: [{ content: text('Cast off') }, { content: text('Row'), children: [{ type: 'list', items: [{ content: text('Steady') }] }] }] },
    { type: 'heading', level: 2, text: 'Moorings' },
    { type: 'table', head: ['Tide', 'Time'], rows: [['High', '06:12'], ['Low', '12:30']] },
    { type: 'code', lang: 'sh', value: 'knot --tight\n' },
    { type: 'image', src: './img/map.png', alt: 'Map <of> the bay', width: '100' },
  ],
};

test('render --format docx writes a Word file: Title and Heading styles, numbered lists, a table, a link, an image packed in', () => {
  fs.mkdirSync(path.join(tmp, 'one', 'img'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'one', 'img', 'map.png'), png);
  const file = path.join(tmp, 'one', 'guide.json');
  fs.writeFileSync(file, JSON.stringify(guide));
  const out = path.join(tmp, 'guide.docx');
  const r = run(['render', file, '--format', 'docx', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  assert.equal(r.stdout, '');
  const parts = unzip(fs.readFileSync(out));
  assert.deepEqual([...parts.keys()], ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml', 'word/numbering.xml', 'word/media/image1.png']);
  for (const [name, data] of parts) if (/\.(?:xml|rels)$/.test(name)) wellFormed(data.toString('utf8'), name);
  const get = (name) => parts.get(name).toString('utf8');
  const doc = get('word/document.xml');
  assert.match(doc, /<w:pStyle w:val="Title"\/><\/w:pPr><w:r><w:t xml:space="preserve">Harbour guide<\/w:t>/);
  assert.match(doc, /<w:pStyle w:val="Heading1"\/><\/w:pPr><w:r><w:t xml:space="preserve">Tides</);
  assert.match(doc, /<w:pStyle w:val="Heading2"\/><\/w:pPr><w:r><w:t xml:space="preserve">Moorings</);
  // Two ordered items at level 0 of one list, the nested bullet at level 1 of its own.
  assert.deepEqual([...doc.matchAll(/<w:numPr><w:ilvl w:val="(\d)"\/><w:numId w:val="(\d+)"\/><\/w:numPr>/g)].map((m) => [m[1], m[2]]), [['0', '1'], ['0', '1'], ['1', '2']]);
  const numbering = get('word/numbering.xml');
  assert.match(numbering, /<w:num w:numId="1"><w:abstractNumId w:val="1"\/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"\/>/, 'the ordered list starts at 3');
  assert.match(numbering, /<w:num w:numId="2"><w:abstractNumId w:val="0"\/><\/w:num>/, 'the nested list is bullets');
  assert.match(doc, /<w:tbl>.*<w:tr><w:trPr><w:tblHeader\/><\/w:trPr>.*Tide.*<\/w:tbl>/s, 'a table whose header row repeats');
  assert.equal((doc.match(/<w:tr>/g) ?? []).length, 3);
  const link = doc.match(/<w:hyperlink r:id="(rId\d+)"><w:r><w:rPr><w:rStyle w:val="Hyperlink"\/><\/w:rPr><w:t xml:space="preserve">the chart</)?.[1];
  assert.ok(link, 'the link is a hyperlink');
  const rels = get('word/_rels/document.xml.rels');
  assert.match(rels, new RegExp(`Id="${link}" Type="[^"]+/hyperlink" Target="https://example.com/tides" TargetMode="External"`));
  assert.match(doc, /<w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve"> &amp; bring rope</);
  assert.match(doc, /<w:pStyle w:val="CodeLang_sh"\/><\/w:pPr><w:r><w:t xml:space="preserve">knot --tight<\/w:t><w:br\/><\/w:r>/);
  // 100 pixels wide by the block, 50 high by the file's shape; 9525 EMU a pixel.
  assert.match(doc, /<wp:extent cx="952500" cy="476250"\/><wp:docPr id="1" name="Picture 1" descr="Map &lt;of&gt; the bay"\/>/);
  const image = doc.match(/<a:blip r:embed="(rId\d+)"\/>/)?.[1];
  assert.match(rels, new RegExp(`Id="${image}" Type="[^"]+/image" Target="media/image1.png"`));
  assert.deepEqual(parts.get('word/media/image1.png'), png);
  assert.match(get('[Content_Types].xml'), /<Default Extension="png" ContentType="image\/png"\/>/);
  const styles = get('word/styles.xml');
  for (let n = 1; n <= 6; n++) assert.match(styles, new RegExp(`w:styleId="Heading${n}"><w:name w:val="heading ${n}"/>.*?<w:outlineLvl w:val="${n - 1}"/>`), `Heading${n}`);
  assert.match(styles, /w:styleId="CodeLang_sh"><w:name w:val="Code sh"\/><w:basedOn w:val="Code"\/>/);
});

test('render --format docx needs -o, and --section cuts it as for other formats', () => {
  const file = path.join(tmp, 'cut.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Tides' }, { type: 'paragraph', text: 'Noon' }, { type: 'heading', level: 2, text: 'Moorings' }, { type: 'paragraph', text: 'Rings' }] }));
  for (const args of [[], ['-o', '-']]) {
    const r = run(['render', file, '--format', 'docx', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--format docx writes a file, not stdout; give it with -o <out\.docx>/);
    assert.equal(r.stdout, '');
  }
  const out = path.join(tmp, 'cut.docx');
  assert.equal(run(['render', file, '--format', 'docx', '--section', 'moorings', '-o', out]).status, 0);
  const doc = unzip(fs.readFileSync(out)).get('word/document.xml').toString('utf8');
  assert.match(doc, /Moorings.*Rings/s);
  assert.doesNotMatch(doc, /Tides|Noon/);
});
