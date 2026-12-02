// SPDX-License-Identifier: Apache-2.0
// The book tool gives the EPUB portable-doc book writes for the same docs as files, checked as
// book --check checks it; render format man gives the page render --format man prints.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { unzip } from '../cli/zip.js';
import { checkEpub } from '../cli/epub-check.js';
import { epubReply } from './tools/book.js';
import { TOOLS, callTool } from './tools.js';

const BIN = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-book-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Synthetic: a 1×1 png and two short chapters, the second with no title and a data: image.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const DOCS = [
  {
    name: '1-tides.json',
    doc: {
      title: 'Tides',
      meta: { author: 'Harbour office', date: '2026-11-01' },
      blocks: [
        { id: 'h1', type: 'heading', level: 1, text: 'Tides' },
        { id: 'p1', type: 'paragraph', text: 'The tide turns twice a day.' },
        { id: 'h2', type: 'heading', level: 2, text: 'Spring tides' },
        { id: 'p2', type: 'paragraph', text: 'Charts follow.' },
      ],
    },
  },
  {
    name: '2-charts.json',
    doc: {
      blocks: [
        { id: 'h3', type: 'heading', level: 1, text: 'Charts' },
        { id: 'dot', type: 'image', src: `data:image/png;base64,${PNG}`, alt: 'A dot on the bay' },
      ],
    },
  },
];

let made = 0;
// The book portable-doc book writes for DOCS as files in a folder, with the flags given.
function cliBook(flags = []) {
  const dir = path.join(tmp, `docs-${++made}`);
  fs.mkdirSync(dir);
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const out = path.join(tmp, `book-${made}.epub`);
  const r = spawnSync(process.execPath, [BIN, 'book', dir, '-o', out, ...flags], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return fs.readFileSync(out);
}

const ok = async (name, args) => {
  const reply = await callTool({}, name, args);
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const entries = (bytes) => unzip(bytes).map((e) => [e.name, e.data.toString('latin1')]);
const spine = (bytes) => [...unzip(bytes).find((e) => e.name === 'EPUB/package.opf').data.toString('utf8').matchAll(/<itemref idref="([^"]+)"/g)].map((m) => m[1]);

test('book is a tool, local and read-only, taking 1 to 50 docs', () => {
  const tool = TOOLS.find((t) => t.name === 'book');
  assert.ok(tool);
  assert.equal(tool.annotations.openWorldHint, false);
  assert.equal(tool.inputSchema.properties.docs.maxItems, 50);
  assert.deepEqual(tool.inputSchema.required, ['docs']);
});

test('two docs give the EPUB portable-doc book writes for them as files, and it passes book --check', async () => {
  const { epub, bytes, chapters } = await ok('book', { docs: DOCS, title: 'Harbour' });
  const got = Buffer.from(epub, 'base64');
  const written = cliBook(['--title', 'Harbour']);
  assert.equal(bytes, got.length);
  assert.equal(chapters, 2);
  assert.deepEqual(entries(got), entries(written), 'the same entries, in the same order, with the same contents');
  assert.deepEqual(spine(got), ['chapter-1', 'chapter-2']);
  assert.deepEqual(spine(got), spine(written));
  assert.ok(got.equals(written), 'the same bytes');
  assert.deepEqual(checkEpub(got), []);
  const two = unzip(got).find((e) => e.name === 'EPUB/chapter-2.xhtml').data.toString('utf8');
  assert.ok(two.includes(`src="data:image/png;base64,${PNG}"`), 'the data: image stays inline');
  const nav = unzip(got).find((e) => e.name === 'EPUB/nav.xhtml').data.toString('utf8');
  assert.match(nav, /Spring tides/);
  assert.match(nav, /2-charts/, 'a chapter with no title is named by its name');
});

test('a cover data URI adds the cover item, as --cover does', async () => {
  const { epub } = await ok('book', { docs: DOCS, title: 'Harbour', cover: `data:image/png;base64,${PNG}`, author: ['Ada', 'Grace'], lang: 'nb' });
  const got = Buffer.from(epub, 'base64');
  const file = path.join(tmp, 'cover.png');
  fs.writeFileSync(file, Buffer.from(PNG, 'base64'));
  const written = cliBook(['--title', 'Harbour', '--cover', file, '--author', 'Ada', '--author', 'Grace', '--lang', 'nb']);
  assert.ok(got.equals(written), 'the same bytes as book --cover');
  const opf = unzip(got).find((e) => e.name === 'EPUB/package.opf').data.toString('utf8');
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.deepEqual(spine(got), ['cover', 'chapter-1', 'chapter-2']);
  assert.deepEqual(checkEpub(got), []);
});

test('a bad cover, a bad lang, a path for a name or a broken doc is refused', async () => {
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: './cover.png' }), invalid(/cover must be a data:image/));
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: 'data:image/png;base64,AAAA' }), invalid(/not a png or jpeg/));
  await assert.rejects(callTool({}, 'book', { docs: DOCS, lang: 'not a tag' }), invalid(/lang takes a language tag/));
  await assert.rejects(callTool({}, 'book', { docs: [{ name: 'a/b.json', doc: DOCS[0].doc }] }), invalid(/a file name, not a path/));
  await assert.rejects(callTool({}, 'book', { docs: [] }), invalid(/1 to 50/));
  const broken = await callTool({}, 'book', { docs: [{ name: 'x.json', doc: { blocks: [{ type: 'divider', tone: 'x' }] } }] });
  assert.equal(broken.isError, true);
  assert.match(broken.structuredContent.error, /docs\[0\] "x\.json" does not validate/);
});

test('a reply over the limit is refused, naming its size', () => {
  const book = Buffer.alloc(4000, 1);
  const refused = epubReply(book, 1, [], 3000);
  assert.equal(refused.isError, true);
  assert.match(refused.structuredContent.error, /^the book is 4000 bytes, \d+ as a reply, over the 3000 one reply may carry/);
  const fits = epubReply(book, 1, [], 1_000_000);
  assert.equal(fits.isError, undefined);
  assert.equal(fits.structuredContent.bytes, 4000);
});

test('render format man gives the page render --format man prints, with name and man_section', async () => {
  const doc = DOCS[0].doc;
  for (const [args, flags] of [[{}, []], [{ name: 'tide', man_section: 5 }, ['--name', 'tide', '--man-section', '5']], [{ man_section: '3p' }, ['--man-section', '3p']]]) {
    const { man } = await ok('render', { doc, format: 'man', ...args });
    const r = spawnSync(process.execPath, [BIN, 'render', '--format', 'man', ...flags], { input: JSON.stringify(doc), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(man, r.stdout, JSON.stringify(args));
  }
  const { man } = await ok('render', { doc, format: 'man', name: 'tide', man_section: 5 });
  assert.match(man, /^\.TH "?TIDE"? "?5"?/m);
  await assert.rejects(callTool({}, 'render', { doc, format: 'man', man_section: 10 }), invalid(/man_section must be 1 to 9/));
  await assert.rejects(callTool({}, 'render', { doc, format: 'markdown', name: 'tide' }), invalid(/name applies only to format man/));
});
