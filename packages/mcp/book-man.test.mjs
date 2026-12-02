// SPDX-License-Identifier: Apache-2.0
// The book tool and render's man format: the EPUB portable-doc book writes for the same docs as files, and the
// man page portable-doc render --format man prints, both made locally.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { unzip } from '../cli/zip.js';
import { checkEpub } from '../cli/epub-check.js';
import { MAX_REPLY_BYTES, TOOLS, callTool } from './tools.js';

const BIN = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-book-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const cli = (args, input) => spawnSync(process.execPath, [BIN, ...args], { input, encoding: 'utf8', env: { ...process.env, SOURCE_DATE_EPOCH: '' } });

// Synthetic: two chapters, a heading each, a wikilink from the first to the second and a data: image.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const INTRO = {
  title: 'Harbour intro',
  meta: { date: '2026-11-01' },
  blocks: [
    { id: 'h1', type: 'heading', level: 1, text: 'Welcome' },
    { id: 'p1', type: 'paragraph', content: [{ type: 'text', value: 'Read ' }, { type: 'wikilink', target: 'Tides', children: [] }, { type: 'text', value: ' before you sail.' }] },
    { id: 'dot', type: 'image', src: `data:image/png;base64,${PNG}`, alt: 'A dot' },
  ],
};
const TIDES = {
  title: 'Tides',
  blocks: [
    { id: 'h2', type: 'heading', level: 1, text: 'Tides' },
    { id: 'h3', type: 'heading', level: 2, text: 'Neap and spring' },
    { id: 'p2', type: 'paragraph', text: 'The tide turns twice a day.' },
  ],
};
const DOCS = [{ name: 'a-intro.json', doc: INTRO }, { name: 'b-tides.json', doc: TIDES }];

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const book = async (args) => {
  const reply = await callTool({}, 'book', { docs: DOCS, ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 400));
  return reply.structuredContent;
};
const entries = (bytes) => new Map(unzip(bytes).map((e) => [e.name, e.data]));
const spine = (opf) => [...opf.matchAll(/<itemref idref="([^"]+)"/g)].map((m) => m[1]);

test('book is a tool taking docs of { name, doc } and title, author, lang and cover', () => {
  const tool = TOOLS.find((t) => t.name === 'book');
  assert.ok(tool);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['docs', 'title', 'author', 'lang', 'cover']);
  assert.deepEqual(tool.inputSchema.required, ['docs']);
  assert.equal(tool.annotations.openWorldHint, false, 'it fetches nothing');
});

test('book with two docs gives the bytes portable-doc book writes for them as files, and book --check passes', async () => {
  const { epub, bytes, chapters } = await book({ title: 'Harbour book' });
  const ours = Buffer.from(epub, 'base64');
  assert.equal(bytes, ours.length);
  assert.equal(chapters, 2);

  const folder = path.join(tmp, 'docs');
  fs.mkdirSync(folder);
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(folder, name), JSON.stringify(doc));
  const out = path.join(tmp, 'cli.epub');
  const r = cli(['book', folder, '-o', out, '--title', 'Harbour book']);
  assert.equal(r.status, 0, r.stderr);
  const theirs = fs.readFileSync(out);
  assert.deepEqual([...entries(ours).keys()], [...entries(theirs).keys()]);
  const opf = entries(ours).get('EPUB/package.opf').toString('utf8');
  assert.deepEqual(spine(opf), ['chapter-1', 'chapter-2']);
  assert.deepEqual(spine(opf), spine(entries(theirs).get('EPUB/package.opf').toString('utf8')));
  assert.ok(ours.equals(theirs), 'the same bytes as portable-doc book');

  // The data: image is packed into the book and the wikilink points at the second chapter.
  const chapter = entries(ours).get('EPUB/chapter-1.xhtml').toString('utf8');
  assert.match(chapter, /src="\.\/images\/image-1\.png"/);
  assert.match(chapter, /href="chapter-2\.xhtml"/);
  assert.ok(entries(ours).get('EPUB/images/image-1.png').equals(Buffer.from(PNG, 'base64')));
  assert.match(entries(ours).get('EPUB/nav.xhtml').toString('utf8'), /Neap and spring/);

  const ourFile = path.join(tmp, 'mcp.epub');
  fs.writeFileSync(ourFile, ours);
  const check = cli(['book', '--check', ourFile]);
  assert.equal(check.status, 0, check.stderr);
});

test('a cover data URI adds the cover page and image; author and lang go into the package', async () => {
  const { epub } = await book({ title: 'Harbour book', author: 'Harbour office', lang: 'nb', cover: `data:image/png;base64,${PNG}` });
  const bytes = Buffer.from(epub, 'base64');
  assert.deepEqual(checkEpub(bytes), []);
  const files = entries(bytes);
  assert.ok(files.get('EPUB/images/cover.png').equals(Buffer.from(PNG, 'base64')));
  assert.match(files.get('EPUB/cover.xhtml').toString('utf8'), /<img src="images\/cover\.png" alt="Harbour book"\/>/);
  const opf = files.get('EPUB/package.opf').toString('utf8');
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /<dc:creator>Harbour office<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.deepEqual(spine(opf), ['cover', 'chapter-1', 'chapter-2']);
  assert.match(files.get('EPUB/nav.xhtml').toString('utf8'), /<a epub:type="cover" href="cover\.xhtml">Cover<\/a>/);
});

test('book refuses a bad cover, an empty docs list and a broken doc', async () => {
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: 'https://example.com/cover.png' }), invalid(/cover must be a data:image\/png or data:image\/jpeg URI/));
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: `data:image/jpeg;base64,${PNG}` }), invalid(/cover is not a jpeg image/));
  await assert.rejects(callTool({}, 'book', { docs: [] }), invalid(/docs must hold 1 to 50 entries, got 0/));
  await assert.rejects(callTool({}, 'book', { docs: [{ doc: INTRO }] }), invalid(/docs\[0\] must be \{ name, doc \}/));
  const broken = await callTool({}, 'book', { docs: [DOCS[0], { name: 'bad.json', doc: { blocks: [{ type: 5 }] } }] });
  assert.equal(broken.isError, true);
  assert.match(broken.structuredContent.error, /^docs\[1\] does not validate/);
});

test('a book over the reply limit is refused, naming its size', async () => {
  const big = crypto.randomBytes(8 * 1024 * 1024).toString('base64');
  const doc = { title: 'Big', blocks: [{ id: 'img', type: 'image', src: `data:image/png;base64,${big}`, alt: 'Noise' }] };
  const reply = await callTool({}, 'book', { docs: [{ name: 'big.json', doc }] });
  assert.equal(reply.isError, true);
  assert.match(reply.content[0].text, new RegExp(`the book is \\d+ bytes, \\d+ as base64, over the ${MAX_REPLY_BYTES} one reply may carry`));
});

// Synthetic: a small tool's page, a NAME line from the h1 and the paragraph under it.
const MAN_DOC = {
  title: 'tide',
  meta: { date: '2026-11-01', version: '1.2' },
  blocks: [
    { id: 'n', type: 'heading', level: 1, text: 'tide' },
    { id: 'd', type: 'paragraph', text: 'print the next high tide' },
    { id: 's', type: 'heading', level: 2, text: 'Options' },
    { id: 'o', type: 'paragraph', text: 'Use --port to pick a harbour.' },
  ],
};

test('render format man gives { man }, what render --format man prints', async () => {
  const { format, name, man_section } = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.ok(format.enum.includes('man'));
  assert.equal(name.type, 'string');
  assert.ok(man_section);
  for (const [args, flags] of [[{}, []], [{ name: 'tidectl', man_section: 8 }, ['--name', 'tidectl', '--man-section', '8']], [{ man_section: '3p' }, ['--man-section', '3p']]]) {
    const reply = await callTool({}, 'render', { doc: MAN_DOC, format: 'man', ...args });
    assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
    const r = cli(['render', '--format', 'man', ...flags], JSON.stringify(MAN_DOC));
    assert.equal(r.status, 0, r.stderr);
    assert.equal(reply.structuredContent.man, r.stdout);
  }
  assert.match((await callTool({}, 'render', { doc: MAN_DOC, format: 'man', name: 'tidectl', man_section: 8 })).structuredContent.man, /^\.TH "?TIDECTL"? "?8"?/m);
});

test('render refuses name or man_section off format man, and a bad man_section', async () => {
  await assert.rejects(callTool({}, 'render', { doc: MAN_DOC, format: 'markdown', name: 'tide' }), invalid(/name applies only to format man, not markdown/));
  await assert.rejects(callTool({}, 'render', { doc: MAN_DOC, man_section: 1 }), invalid(/man_section applies only to format man, not html/));
  await assert.rejects(callTool({}, 'render', { doc: MAN_DOC, format: 'man', man_section: 0 }), invalid(/man_section must be 1 to 9/));
  await assert.rejects(callTool({}, 'render', { doc: MAN_DOC, format: 'man', man_section: 1.5 }), invalid(/man_section must be 1 to 9/));
  const broken = await callTool({}, 'render', { doc: { blocks: [{ type: 5 }] }, format: 'man' });
  assert.equal(broken.isError, true);
  assert.match(broken.structuredContent.error, /does not validate/);
});
