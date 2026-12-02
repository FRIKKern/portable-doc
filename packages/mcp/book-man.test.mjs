// SPDX-License-Identifier: Apache-2.0
// The book tool gives the EPUB portable-doc book writes for the same docs as files, checked as book --check
// checks it; render format man gives what render --format man prints.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { checkEpub } from '../cli/epub-check.js';
import { unzip } from '../cli/zip.js';
import { MAX_REPLY_BYTES, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-book-man-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const value = (reply) => reply.structuredContent ?? JSON.parse(reply.content[0].text);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const dataUri = `data:image/png;base64,${png.toString('base64')}`;
// The package's time is when the book was made, so two books are compared with it set aside.
const timeless = (e) => (e.name === 'EPUB/package.opf' ? e.data.toString('utf8').replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '') : e.data.toString('base64'));

const docs = [
  {
    name: '1-tides.json',
    doc: {
      title: 'Tides',
      meta: { lang: 'nb' },
      blocks: [
        { type: 'heading', level: 1, text: 'Tides' },
        { type: 'paragraph', text: 'The tide turns at noon & again at night.' },
        { type: 'heading', level: 2, text: 'Charts' },
        { type: 'image', src: dataUri, alt: 'Chart' },
      ],
    },
  },
  { name: '2-moorings.json', doc: { title: 'Moorings', blocks: [{ type: 'heading', level: 1, text: 'Moorings' }, { type: 'paragraph', text: 'Bring <rope>.' }] } },
];

test('book gives the EPUB portable-doc book writes for the same docs as files: same entries, same spine, and book --check passes', async () => {
  const folder = path.join(tmp, 'harbour');
  fs.mkdirSync(folder);
  for (const { name, doc } of docs) fs.writeFileSync(path.join(folder, name), JSON.stringify(doc));
  const out = path.join(tmp, 'harbour.epub');
  const r = await cli(['book', folder, '-o', out, '--title', 'Harbour']);
  assert.equal(r.status, 0, r.stderr);
  const written = unzip(fs.readFileSync(out));

  const reply = await callTool({}, 'book', { docs, title: 'Harbour' });
  assert.ok(!reply.isError, reply.content[0].text);
  const got = value(reply);
  const bytes = Buffer.from(got.epub, 'base64');
  assert.equal(got.bytes, bytes.length);
  assert.equal(got.chapters, 2);
  assert.deepEqual(checkEpub(bytes), []);
  const entries = unzip(bytes);
  assert.deepEqual(entries.map((e) => e.name), written.map((e) => e.name));
  assert.deepEqual(entries.map(timeless), written.map(timeless));
  const opf = entries.find((e) => e.name === 'EPUB/package.opf').data.toString('utf8');
  assert.match(opf, /<spine>\n<itemref idref="chapter-1"\/>\n<itemref idref="chapter-2"\/>\n<\/spine>/);
  assert.match(opf, /<dc:language>nb<\/dc:language>/);
  assert.match(entries.find((e) => e.name === 'EPUB/chapter-1.xhtml').data.toString('utf8'), /src="data:image\/png;base64,/, 'a data: image stays inline');
});

test('book with author, lang and a cover data URI adds the creator and the cover-image item; a bad cover is InvalidParams', async () => {
  const got = value(await callTool({}, 'book', { docs, author: 'Harbour office', lang: 'en', cover: dataUri }));
  const bytes = Buffer.from(got.epub, 'base64');
  assert.deepEqual(checkEpub(bytes), []);
  const entries = unzip(bytes);
  const opf = entries.find((e) => e.name === 'EPUB/package.opf').data.toString('utf8');
  assert.match(opf, /<dc:title>Tides<\/dc:title>/, 'the first doc titles the book');
  assert.match(opf, /<dc:language>en<\/dc:language>/);
  assert.match(opf, /<dc:creator>Harbour office<\/dc:creator>/);
  assert.match(opf, /<meta name="cover" content="cover-image"\/>/);
  assert.match(opf, /<item id="cover-image" href="images\/cover.png" media-type="image\/png" properties="cover-image"\/>/);
  assert.deepEqual(entries.find((e) => e.name === 'EPUB/images/cover.png').data, png);
  for (const cover of ['https://example.com/cover.png', 'data:image/gif;base64,R0lGOD==', `data:image/png;base64,${Buffer.alloc(3 * 1024 * 1024).toString('base64')}`]) {
    await assert.rejects(callTool({}, 'book', { docs, cover }), (e) => e.code === ErrorCode.InvalidParams && /cover/.test(e.message));
  }
});

test('book refuses a duplicate name and an invalid doc', async () => {
  await assert.rejects(callTool({}, 'book', { docs: [docs[0], docs[0]] }), (e) => e.code === ErrorCode.InvalidParams && /duplicate/.test(e.message));
  const reply = await callTool({}, 'book', { docs: [docs[0], { name: 'bad.json', doc: { blocks: [{ type: 'nope' }] } }] });
  assert.equal(reply.isError, true);
  assert.match(value(reply).error, /docs\[1\] \(bad\.json\) does not validate/);
});

test('a book over the reply limit is refused, naming its size', async () => {
  // Random base64 text barely deflates, so the book's base64 is past MAX_REPLY_BYTES.
  const noise = crypto.randomBytes(Math.ceil(MAX_REPLY_BYTES * 1.1)).toString('base64');
  const reply = await callTool({}, 'book', { docs: [{ name: 'big.json', doc: { blocks: [{ type: 'paragraph', text: noise }] } }] });
  assert.equal(reply.isError, true);
  assert.match(value(reply).error, new RegExp(`^the book is \\d+ bytes, \\d+ as base64, over the ${MAX_REPLY_BYTES} one reply may carry`));
});

test('render format man gives what render --format man prints, with name and man_section as --name and --man-section', async () => {
  const doc = { title: 'harbour', meta: { date: '2026-12-01' }, blocks: [{ type: 'heading', level: 1, text: 'harbour' }, { type: 'paragraph', text: 'plan the tides' }, { type: 'heading', level: 2, text: 'Options' }, { type: 'paragraph', text: 'Use -v for more.' }] };
  const file = path.join(tmp, 'harbour.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const plain = await cli(['render', file, '--format', 'man']);
  assert.equal(plain.status, 0, plain.stderr);
  assert.deepEqual(value(await callTool({}, 'render', { doc, format: 'man' })), { man: plain.stdout });
  const named = await cli(['render', file, '--format', 'man', '--name', 'tide', '--man-section', '8']);
  assert.equal(named.status, 0, named.stderr);
  assert.deepEqual(value(await callTool({}, 'render', { doc, format: 'man', name: 'tide', man_section: 8 })), { man: named.stdout });
  assert.deepEqual(value(await callTool({}, 'render', { doc, format: 'man', name: 'tide', man_section: '8' })), { man: named.stdout });
  await assert.rejects(callTool({}, 'render', { doc, format: 'man', man_section: 10 }), (e) => e.code === ErrorCode.InvalidParams && /man_section must be 1 to 9/.test(e.message));
  await assert.rejects(callTool({}, 'render', { doc, format: 'text', name: 'tide' }), (e) => e.code === ErrorCode.InvalidParams && /name applies only to format man/.test(e.message));
});
