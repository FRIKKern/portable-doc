// SPDX-License-Identifier: Apache-2.0
// render's docx format: the Word file portable-doc render --format docx writes, as base64, rendered
// locally: a data:image packed in, a web image linked and never fetched, a local path left out with a notice.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { unzip } from '../cli/zip.js';
import { TOOLS, callTool } from './tools.js';

const BIN = fileURLToPath(new URL('../cli/bin/portable-doc.mjs', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-mcp-docx-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Synthetic: a 1×1 png, three sections, a web image and a data: image under Install.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const para = (id, text) => ({ id, type: 'paragraph', text });
const h2 = (id, text) => ({ id, type: 'heading', level: 2, text });
const DOC = {
  title: 'Harbour guide',
  blocks: [
    h2('intro', 'Intro'),
    para('p1', 'Tides turn twice a day.'),
    { type: 'heading', level: 2, text: 'Install' },
    para('p2', 'Fetch the charts.'),
    { id: 'map', type: 'image', src: 'https://example.com/chart.png', alt: 'Chart of the bay' },
    { id: 'dot', type: 'image', src: `data:image/png;base64,${PNG}`, alt: 'A dot' },
    { id: 'run', type: 'code', value: 'make tide' },
    h2('faq', 'Questions'),
    para('p3', 'Ask the harbour master.'),
  ],
};

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
const ok = async (args, doc = DOC) => {
  const reply = await callTool({}, 'render', { doc, format: 'docx', ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
const parts = (base64) => new Map(unzip(Buffer.from(base64, 'base64')).map((e) => [e.name, e.data]));
const documentXml = (base64) => parts(base64).get('word/document.xml').toString('utf8');

test('render lists docx among its formats', () => {
  const { format } = TOOLS.find((t) => t.name === 'render').inputSchema.properties;
  assert.ok(format.enum.includes('docx'));
});

test('format docx gives { docx, bytes }, the bytes portable-doc render --format docx writes', async () => {
  const { docx, bytes, notices } = await ok({});
  const out = path.join(tmp, 'guide.docx');
  const r = spawnSync(process.execPath, [BIN, 'render', '--format', 'docx', '-o', out], { input: JSON.stringify(DOC), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const written = fs.readFileSync(out);
  assert.ok(Buffer.from(docx, 'base64').equals(written), 'the same bytes, its fixed timestamps included');
  assert.equal(bytes, written.length);
  assert.equal(notices, undefined);
});

test('a data:image is packed in; a web image is its alt text linked to its address', async () => {
  const { docx } = await ok({});
  const files = parts(docx);
  assert.ok(files.get('word/media/image1.png').equals(Buffer.from(PNG, 'base64')));
  assert.match(files.get('word/_rels/document.xml.rels').toString('utf8'), /Target="https:\/\/example\.com\/chart\.png" TargetMode="External"/);
  assert.match(documentXml(docx), /Chart of the bay/);
});

test('section #install cuts it, and omit_types leaves blocks out', async () => {
  const cut = documentXml((await ok({ section: '#install' })).docx);
  assert.match(cut, /Fetch the charts\./);
  assert.doesNotMatch(cut, /Tides turn|harbour master/);
  const bare = documentXml((await ok({ omit_types: ['code'] })).docx);
  assert.doesNotMatch(bare, /make tide/);
  assert.match(bare, /Fetch the charts\./);
});

test('a local image path is left out with a notice, its alt text written, no file read', async () => {
  fs.writeFileSync(path.join(tmp, 'dot.png'), Buffer.from(PNG, 'base64'));
  const doc = { blocks: [{ id: 'local', type: 'image', src: './dot.png', alt: 'The local dot' }] };
  const { docx, notices } = await ok({}, doc);
  assert.deepEqual(notices, ['image ./dot.png is a local file, and no file is read here; its alt text is written']);
  assert.match(documentXml(docx), /The local dot/);
  assert.ok(![...parts(docx).keys()].some((n) => n.startsWith('word/media/')));
});

test('standalone, width, links and heading_offset with docx are InvalidParams naming their formats', async () => {
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'docx', width: 72 }), invalid(/width applies only to format text, not docx/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'docx', standalone: true }), invalid(/standalone applies only to format html, not docx/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'docx', links: 'inline' }), invalid(/links applies only to format markdown or text, not docx/));
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'docx', heading_offset: 1 }), invalid(/heading_offset applies only to format markdown, not docx/));
});

test('format docx fetches nothing, even with a web image and BARKPARK_URL set', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (...args) => {
    calls.push(args);
    throw new Error('fetch called');
  });
  const reply = await callTool({ base: 'https://reader.example' }, 'render', { doc: DOC, format: 'docx' });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  assert.deepEqual(calls, []);
});

test('a broken doc with format docx is a tool error with the errors', async () => {
  const reply = await callTool({}, 'render', { doc: { blocks: [{ type: 'heading', level: 9, text: 'x' }] }, format: 'docx' });
  assert.equal(reply.isError, true);
  assert.deepEqual(reply.structuredContent.errors.map((e) => e.code), ['value_not_allowed']);
});
