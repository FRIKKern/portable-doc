// SPDX-License-Identifier: Apache-2.0
// The bundle tool gives, for a doc and the files it is sent, the bytes portable-doc bundle writes for the
// same doc saved as a file with the same files beside it, in a throwaway folder under os.tmpdir().
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { unzip } from '../cli/zip.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-bundle-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const CHART = Buffer.concat([PNG, Buffer.from('chart')]);
const doc = {
  title: 'Tides',
  blocks: [
    { id: 'chart', type: 'image', src: 'img/tide-chart.png', alt: 'Tide chart' },
    { id: 'pier', type: 'image', src: 'pier.png', alt: 'The north pier' },
    { id: 'buoy', type: 'image', src: 'buoy.png', alt: 'A buoy' },
    { id: 'logo', type: 'image', src: 'https://example.com/logo.png', alt: 'Harbour office' },
  ],
};
const sent = [
  { path: 'harbour/pier.png', data: PNG.toString('base64') },
  { path: 'harbour/img/tide-chart.png', data: CHART.toString('base64') },
];

async function cli(args) {
  let stderr = '';
  const io = { stdout: () => {}, stderr: (t) => void (stderr += t), readStdin: async () => '', stdinIsTTY: true };
  return { status: await main(args, io), stderr };
}

const call = async (args) => (await callTool({}, 'bundle', args)).structuredContent;
const refused = (args, words) => assert.rejects(callTool({}, 'bundle', args), (e) => e.code === ErrorCode.InvalidParams && words.test(e.message));

test('bundle is a tool, after redact', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'redact') + 1]?.name, 'bundle');
});

test('a doc with two images sent as base64 gives the bytes portable-doc bundle writes for the same files, and a missing image is listed', async () => {
  const folder = path.join(tmp, 'harbour');
  fs.mkdirSync(path.join(folder, 'img'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'tides.json'), `${JSON.stringify(doc, null, 2)}\n`);
  fs.writeFileSync(path.join(folder, 'pier.png'), PNG);
  fs.writeFileSync(path.join(folder, 'img', 'tide-chart.png'), CHART);
  const out = path.join(tmp, 'tides.pdoc.zip');
  const run = await cli(['bundle', path.join(folder, 'tides.json'), '-o', out]);
  assert.equal(run.status, 0, run.stderr);
  const reply = await call({ doc, name: 'harbour/tides.json', files: sent });
  const zip = Buffer.from(reply.zip, 'base64');
  assert.ok(zip.equals(fs.readFileSync(out)), 'the tool and the command give different zips');
  assert.equal(reply.bytes, zip.length);
  assert.deepEqual(reply.manifest.entries.map((e) => e.name), ['doc.json', 'img/tide-chart.png', 'pier.png']);
  assert.equal(reply.manifest.doc, 'tides.json');
  assert.deepEqual(reply.missing, ['harbour/buoy.png']);
  assert.deepEqual(reply.left_out, []);
  assert.ok(unzip(zip).find((e) => e.name === 'pier.png').data.equals(PNG));
});

test('two calls give the same bytes, whatever order the files come in', async () => {
  const a = await call({ doc, name: 'harbour/tides.json', files: sent });
  const b = await call({ doc, name: 'harbour/tides.json', files: [...sent].reverse() });
  assert.equal(a.zip, b.zip);
});

test('an address that leaves the folder is left out with why, and a file the doc does not reference is not packed', async () => {
  const reply = await call({ doc: { blocks: [{ type: 'image', src: '../shared/logo.png', alt: 'Logo' }] }, files: [{ path: 'notes.txt', data: Buffer.from('loose').toString('base64') }] });
  assert.deepEqual(reply.left_out, [{ ref: '../shared/logo.png', why: "it leaves the doc's folder" }]);
  assert.deepEqual(reply.manifest.entries.map((e) => e.name), ['doc.json']);
  assert.deepEqual(reply.missing, []);
});

test('a path with .., an absolute path, a path sent twice and data that is not base64 are InvalidParams', async () => {
  const one = (file) => ({ doc, files: [file] });
  await refused(one({ path: '../pier.png', data: '' }), /files\[0\]\.path .* no \.\./);
  await refused(one({ path: 'img/../../pier.png', data: '' }), /files\[0\]\.path/);
  await refused(one({ path: '/etc/pier.png', data: '' }), /files\[0\]\.path/);
  await refused(one({ path: 'C:/pier.png', data: '' }), /files\[0\]\.path/);
  await refused({ doc, files: [sent[0], sent[0]] }, /sent twice/);
  await refused(one({ path: 'pier.png', data: 'not base64!' }), /base64/);
  await refused({ doc, name: '../tides.json' }, /name must be/);
});
