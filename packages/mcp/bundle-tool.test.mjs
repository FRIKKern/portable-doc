// The bundle tool: a doc and the local files it references, sent as base64, packed into the same
// .pdoc.zip `portable-doc bundle` writes from those files on disk. Synthetic docs and bytes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { jsonText } from '../cli/shared.js';
import { unzip } from '../cli/zip.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-bundle-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const DOC = {
  title: 'Tides',
  blocks: [
    { id: 'chart', type: 'image', src: 'img/tide.png', alt: 'Tide chart' },
    { id: 'map', type: 'image', src: 'map%20big.png', alt: 'Harbour map' },
    { id: 'web', type: 'image', src: 'https://example.com/a.png', alt: 'Web' },
  ],
};
// Not real images: bundle packs bytes as they are.
const FILES = { 'harbour/img/tide.png': Buffer.from('tide chart bytes'), 'harbour/img/tide@2x.png': Buffer.from('tide chart bytes, twice'), 'harbour/map big.png': Buffer.from('harbour map bytes') };
const sent = (files) => Object.entries(files).map(([p, data]) => ({ path: p, data: data.toString('base64') }));

async function call(args) {
  const reply = await callTool({}, 'bundle', args);
  assert.equal(reply.isError, undefined, reply.content?.[0]?.text);
  return reply.structuredContent;
}

async function refused(args, words) {
  await assert.rejects(callTool({}, 'bundle', args), (error) => {
    assert.equal(error.code, ErrorCode.InvalidParams);
    assert.match(error.message, words);
    return true;
  });
}

test('bundle is listed, local and read-only, and takes doc, name, files and with_linked', () => {
  const tool = TOOLS.find((t) => t.name === 'bundle');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'name', 'files', 'with_linked']);
});

test('a doc with two images sent as base64 gives the bytes portable-doc bundle writes from the same files', async () => {
  const dir = path.join(tmp, 'same');
  for (const [p, data] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
    fs.writeFileSync(path.join(dir, p), data);
  }
  const file = path.join(dir, 'harbour', 'tides.json');
  fs.writeFileSync(file, jsonText(DOC));
  const out = path.join(tmp, 'same.pdoc.zip');
  const io = { stdout: () => {}, stderr: () => {}, readStdin: async () => '', stdinIsTTY: true };
  assert.equal(await main(['bundle', file, '-o', out], io), 0);
  const got = await call({ doc: DOC, name: 'harbour/tides.json', files: sent(FILES) });
  assert.ok(Buffer.from(got.zip, 'base64').equals(fs.readFileSync(out)), 'the tool zip and the bundle zip differ');
  assert.equal(got.bytes, fs.statSync(out).size);
  assert.deepEqual(got.missing, []);
  assert.deepEqual(got.manifest.entries.map((e) => e.name), ['doc.json', 'img/tide.png', 'img/tide@2x.png', 'map big.png']);
  assert.equal(got.manifest.doc, 'tides.json');
  const entries = unzip(Buffer.from(got.zip, 'base64'));
  assert.equal(entries.find((e) => e.name === 'img/tide.png').data.toString(), 'tide chart bytes');
});

test('two calls give the same bytes', async () => {
  const args = { doc: DOC, name: 'harbour/tides.json', files: sent(FILES) };
  assert.equal((await call(args)).zip, (await call(args)).zip);
});

test('a referenced local file not sent is listed in missing and left out of the zip', async () => {
  const { 'harbour/map big.png': _, ...some } = FILES;
  const got = await call({ doc: DOC, name: 'harbour/tides.json', files: sent(some) });
  assert.deepEqual(got.missing, ['harbour/map big.png']);
  assert.deepEqual(got.manifest.entries.map((e) => e.name), ['doc.json', 'img/tide.png', 'img/tide@2x.png']);
  assert.deepEqual(got.notices, []);
});

test('an address leaving the folder is a notice, never read from files', async () => {
  const doc = { blocks: [{ id: 'up', type: 'image', src: '../secret.png', alt: 'Up' }] };
  const got = await call({ doc, name: 'harbour/tides.json', files: sent({ 'secret.png': Buffer.from('no') }) });
  assert.deepEqual(got.manifest.entries.map((e) => e.name), ['doc.json']);
  assert.deepEqual(got.notices, [{ href: '../secret.png', why: "it leaves the doc's folder" }]);
});

test('a path with .., an absolute path, a path sent twice or data that is not base64 is InvalidParams', async () => {
  const data = Buffer.from('x').toString('base64');
  await refused({ doc: DOC, files: [{ path: '../tide.png', data }] }, /files\[0\]\.path .* no \.\. part/);
  await refused({ doc: DOC, files: [{ path: 'img/../../tide.png', data }] }, /no \.\. part/);
  await refused({ doc: DOC, files: [{ path: '/etc/tide.png', data }] }, /no leading \//);
  await refused({ doc: DOC, files: [{ path: 'C:/tide.png', data }] }, /files\[0\]\.path/);
  await refused({ doc: DOC, files: [{ path: 'a.png', data }, { path: 'a.png', data }] }, /sent twice/);
  await refused({ doc: DOC, files: [{ path: 'a.png', data: 'not base64!' }] }, /not base64/);
  await refused({ doc: DOC, name: '../tides.json' }, /name must be/);
});
