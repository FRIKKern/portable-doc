// SPDX-License-Identifier: Apache-2.0
// The book tool and render's format man: the EPUB portable-doc book writes for the same docs saved as
// files, as base64 and checked as book --check checks it, and the man page render --format man prints.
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
import { MAX_REPLY_BYTES, callTool } from './tools.js';

const BIN = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const cli = (args, input) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', ...(input === undefined ? {} : { input }) });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-book-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Synthetic: two chapters, a wikilink between them, a footnote and a data: image.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const INTRO = {
  title: 'Harbour intro',
  meta: { lang: 'nb', author: 'Harbour office', date: '2026-11-30' },
  blocks: [
    { type: 'heading', level: 1, text: 'Tides' },
    { type: 'paragraph', text: 'The tide turns twice a day [1]. See [[Moorings]].' },
    { type: 'heading', level: 2, text: 'High water' },
    { type: 'paragraph', text: 'Moor before noon.' },
    { type: 'footnote', notes: [{ text: 'Twice, near enough.' }] },
  ],
};
const USAGE = {
  title: 'Moorings',
  blocks: [
    { type: 'heading', level: 1, text: 'Moorings' },
    { type: 'image', src: `data:image/png;base64,${PNG}`, alt: 'A buoy' },
    { type: 'paragraph', text: 'Rope first, then the fenders.' },
  ],
};
const DOCS = [
  { name: '1-intro.json', doc: INTRO },
  { name: '2-moorings.json', doc: USAGE },
];

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const book = async (args) => {
  const reply = await callTool({}, 'book', args);
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
const spine = (entries) => [...entries.find((e) => e.name === 'EPUB/package.opf').data.toString('utf8').matchAll(/<itemref idref="([^"]+)"/g)].map((m) => m[1]);

test('book with two docs gives the base64 of the EPUB portable-doc book writes for them as files, and book --check passes it', async () => {
  const folder = path.join(tmp, 'handbook');
  fs.mkdirSync(folder);
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(folder, name), JSON.stringify(doc));
  const out = path.join(tmp, 'cli.epub');
  const r = cli(['book', folder, '-o', out, '--title', 'Harbour handbook']);
  assert.equal(r.status, 0, r.stderr);
  const written = fs.readFileSync(out);

  const { epub, bytes, chapters } = await book({ docs: DOCS, title: 'Harbour handbook' });
  const sent = Buffer.from(epub, 'base64');
  assert.equal(bytes, sent.length);
  assert.equal(chapters, 2);
  const [mine, theirs] = [unzip(sent), unzip(written)];
  assert.deepEqual(mine.map((e) => e.name), theirs.map((e) => e.name));
  assert.deepEqual(spine(mine), ['chapter-1', 'chapter-2']);
  assert.deepEqual(spine(mine), spine(theirs));
  assert.ok(sent.equals(written), 'the same bytes as portable-doc book writes');

  const nav = mine.find((e) => e.name === 'EPUB/nav.xhtml').data.toString('utf8');
  assert.match(nav, /href="chapter-1\.xhtml#[^"]+">High water</);
  const opf = mine.find((e) => e.name === 'EPUB/package.opf').data.toString('utf8');
  assert.match(opf, /<dc:creator id="creator-1">Harbour office<\/dc:creator>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);

  const saved = path.join(tmp, 'mcp.epub');
  fs.writeFileSync(saved, sent);
  const checked = cli(['book', '--check', saved]);
  assert.equal(checked.status, 0, checked.stderr);
});

test('a cover data URI adds the cover image, a cover page first in the spine', async () => {
  const { epub } = await book({ docs: DOCS, cover: `data:image/png;base64,${PNG}`, author: ['Ada', 'Grace'], lang: 'en' });
  const entries = unzip(Buffer.from(epub, 'base64'));
  assert.ok(entries.find((e) => e.name === 'EPUB/images/cover.png').data.equals(Buffer.from(PNG, 'base64')));
  const opf = entries.find((e) => e.name === 'EPUB/package.opf').data.toString('utf8');
  assert.match(opf, /<item id="cover-image" href="images\/cover\.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.match(opf, /creator-2">Grace</);
  assert.deepEqual(spine(entries), ['cover', 'chapter-1', 'chapter-2']);
});

test('a cover that is not a png or jpeg data URI, an empty docs list or a bad lang is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: 'https://example.com/cover.png' }), invalid(/cover must be a data:image\/png or data:image\/jpeg/));
  await assert.rejects(callTool({}, 'book', { docs: DOCS, cover: 'data:image/png;base64,AAAA' }), invalid(/not a readable png or jpeg/));
  await assert.rejects(callTool({}, 'book', { docs: [] }), invalid(/docs must hold 1 to 50/));
  await assert.rejects(callTool({}, 'book', { docs: DOCS, lang: 'not a tag' }), invalid(/lang must be a language tag/));
});

test('an invalid doc is a tool error naming it', async () => {
  const reply = await callTool({}, 'book', { docs: [DOCS[0], { name: 'bad.json', doc: { blocks: [{ type: 'heading', level: 9 }] } }] });
  assert.equal(reply.isError, true);
  assert.match(reply.structuredContent.error, /^docs\[1\] "bad\.json" does not validate/);
});

test('a book whose reply would pass MAX_REPLY_BYTES is refused, naming its size', async () => {
  // Random base64 text barely deflates, so the book stays about as big as the text.
  const noise = crypto.randomBytes(9 * 1024 * 1024).toString('base64');
  const reply = await callTool({}, 'book', { docs: [{ name: 'noise.json', doc: { blocks: [{ type: 'paragraph', text: noise }] } }] });
  assert.equal(reply.isError, true);
  assert.match(reply.structuredContent.error, new RegExp(`^the book reply would be \\d+ bytes, over the ${MAX_REPLY_BYTES} one reply may carry`));
});

test('render format man gives { man }, what render --format man prints, with name and man_section', async () => {
  const file = path.join(tmp, 'intro.json');
  fs.writeFileSync(file, JSON.stringify(INTRO));
  for (const [args, flags] of [
    [{}, []],
    [{ name: 'harbour', man_section: '3p' }, ['--name', 'harbour', '--man-section', '3p']],
  ]) {
    const r = cli(['render', file, '--format', 'man', ...flags]);
    assert.equal(r.status, 0, r.stderr);
    const reply = await callTool({}, 'render', { doc: INTRO, format: 'man', ...args });
    assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
    assert.deepEqual(reply.structuredContent, { man: r.stdout });
  }
  await assert.rejects(callTool({}, 'render', { doc: INTRO, format: 'text', name: 'harbour' }), invalid(/name applies only to format man, not text/));
  await assert.rejects(callTool({}, 'render', { doc: INTRO, format: 'man', man_section: '10' }), invalid(/man_section must be 1 to 9/));
});
