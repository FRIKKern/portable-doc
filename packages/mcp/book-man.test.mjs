// The book tool and render's format man: the EPUB portable-doc book writes for the same docs as files,
// checked by book --check, a cover image when one is sent, an oversize book refused naming its size,
// and the man page render --format man prints.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { checkEpub } from '../cli/epub-check.js';
import { unzip } from '../cli/zip.js';
import { MAX_REPLY_BYTES, callTool } from './tools.js';

const BIN = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-book-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Synthetic: two chapters, the first with a data: image packed into the book.
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const DATA_PNG = `data:image/png;base64,${PNG.toString('base64')}`;
const TIDES = {
  title: 'Tides',
  meta: { lang: 'nb', date: '2026-05-01' },
  blocks: [
    { type: 'heading', level: 1, text: 'Tides' },
    { type: 'paragraph', text: 'The tide turns at noon & again at night.' },
    { type: 'heading', level: 2, text: 'Charts' },
    { type: 'image', src: DATA_PNG, alt: 'Chart' },
  ],
};
const MOORINGS = {
  meta: { date: '2026-05-02' },
  blocks: [
    { type: 'heading', level: 2, text: 'Moorings' },
    { type: 'paragraph', text: 'See [[Tides]] first.' },
  ],
};
const DOCS = [
  { name: '01-tides.json', doc: TIDES },
  { name: '02-moorings.json', doc: MOORINGS },
];

const cli = (args, input) => {
  const r = spawnSync(process.execPath, [BIN, ...args], { input, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
const book = async (args) => {
  const reply = await callTool({}, 'book', args);
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent ?? JSON.parse(reply.content[0].text);
};
const spine = (bytes) => [...unzip(bytes).find((e) => e.name === 'EPUB/package.opf').data.toString('utf8').matchAll(/<itemref idref="([^"]+)"/g)].map((m) => m[1]);

test('book of two docs gives the bytes portable-doc book writes for them as files, entries and spine alike, and book --check passes', async () => {
  const dir = path.join(tmp, 'harbour');
  fs.mkdirSync(dir);
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const out = path.join(tmp, 'harbour.epub');
  cli(['book', dir, '-o', out, '--title', 'Harbour']);
  const written = fs.readFileSync(out);
  const { epub, bytes, chapters } = await book({ docs: DOCS, title: 'Harbour' });
  const got = Buffer.from(epub, 'base64');
  assert.equal(bytes, got.length);
  assert.equal(chapters, 2);
  assert.deepEqual(unzip(got).map((e) => e.name), unzip(written).map((e) => e.name));
  assert.deepEqual(spine(got), ['chapter-1', 'chapter-2']);
  assert.deepEqual(spine(got), spine(written));
  assert.ok(got.equals(written), 'the same bytes as portable-doc book');
  const chapter = unzip(got).find((e) => e.name === 'EPUB/chapter-1.xhtml').data.toString('utf8');
  assert.match(chapter, /src="\.\/images\/image-1\.png"/, 'a data: image is packed into the book');
  assert.ok(unzip(got).find((e) => e.name === 'EPUB/images/image-1.png').data.equals(PNG));
  assert.deepEqual(checkEpub(got), []);
  const mine = path.join(tmp, 'mcp.epub');
  fs.writeFileSync(mine, got);
  cli(['book', '--check', mine]);
});

test('a cover data URI adds the cover image item, author the dc:creator, and the book still checks sound', async () => {
  const { epub } = await book({ docs: DOCS.slice(0, 1), author: 'Harbour Office', lang: 'en', cover: DATA_PNG });
  const got = Buffer.from(epub, 'base64');
  const entries = unzip(got);
  const opf = entries.find((e) => e.name === 'EPUB/package.opf').data.toString('utf8');
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<dc:creator>Harbour Office<\/dc:creator>/);
  assert.match(opf, /<dc:language>en<\/dc:language>/);
  assert.match(opf, /<dc:title>Tides<\/dc:title>/);
  assert.ok(entries.find((e) => e.name === 'EPUB/images/cover.png').data.equals(PNG));
  assert.deepEqual(checkEpub(got), []);
});

test('book refuses a bad cover, a bad entry and an invalid doc', async () => {
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: 'https://example.com/c.png' }), invalid(/cover must be a data:image\/png/));
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: `data:image/jpeg;base64,${PNG.toString('base64')}` }), invalid(/not a jpeg image/));
  await assert.rejects(callTool({}, 'book', { docs: [{ doc: TIDES }] }), invalid(/docs\[0\] must be \{ name, doc \}/));
  const reply = await callTool({}, 'book', { docs: [DOCS[0], { name: 'broken.json', doc: { blocks: [{ type: 'nope' }] } }] });
  assert.equal(reply.isError, true);
  assert.match(JSON.parse(reply.content[0].text).error, /^docs\[1\] \("broken\.json"\) does not validate/);
});

test('a book whose reply would pass MAX_REPLY_BYTES is refused, naming its size', async () => {
  const noise = crypto.randomBytes(9 * 1024 * 1024).toString('base64');
  const doc = { title: 'Big', meta: { date: '2026-05-01' }, blocks: [{ type: 'image', src: `data:image/png;base64,${noise}`, alt: 'Noise' }] };
  const reply = await callTool({}, 'book', { docs: [{ name: 'big.json', doc }] });
  assert.equal(reply.isError, true);
  const { error } = JSON.parse(reply.content[0].text);
  assert.match(error, new RegExp(`^the book is \\d+ bytes, \\d+ as base64, over the ${MAX_REPLY_BYTES} one reply may carry`));
});

// Synthetic: a small tool's manual.
const MAN = {
  title: 'tidectl',
  blocks: [
    { type: 'heading', level: 1, text: 'tidectl' },
    { type: 'paragraph', text: 'read the tide tables' },
    { type: 'heading', level: 2, text: 'Options' },
    { type: 'paragraph', text: 'Use --port to pick a harbour.' },
  ],
};

test('render format man gives { man } as render --format man prints it, with name and man_section as --name and --man-section', async () => {
  const man = async (args) => {
    const reply = await callTool({}, 'render', { doc: MAN, format: 'man', ...args });
    assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
    return reply.structuredContent.man;
  };
  const input = JSON.stringify(MAN);
  assert.equal(await man({}), cli(['render', '--format', 'man'], input));
  assert.equal(await man({ name: 'tide', man_section: 8 }), cli(['render', '--format', 'man', '--name', 'tide', '--man-section', '8'], input));
  assert.equal(await man({ man_section: '3p' }), cli(['render', '--format', 'man', '--man-section', '3p'], input));
  assert.match(await man({ name: 'tide', man_section: 8 }), /^\.TH "TIDE" "8"/);
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(callTool({}, 'render', { doc: MAN, format: 'markdown', name: 'tide' }), invalid(/name applies only to format man, not markdown/));
  await assert.rejects(callTool({}, 'render', { doc: MAN, format: 'man', man_section: 10 }), invalid(/man_section must be 1 to 9/));
});
