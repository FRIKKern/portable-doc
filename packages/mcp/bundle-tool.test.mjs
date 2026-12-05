// The bundle tool: a doc and the files sent with it packed into the .pdoc.zip portable-doc bundle
// writes for the same doc and files on disk, byte for byte. Synthetic docs and images.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { unzip } from '../cli/zip.js';
import { MAX_MESSAGE_BYTES } from './stdio.js';
import { TOOLS, callTool } from './tools.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
const DOC = {
  title: 'Harbour guide',
  blocks: [
    { id: 'top', type: 'heading', level: 1, text: 'Harbour guide' },
    { id: 'chart', type: 'image', src: './img/chart.png', alt: 'Tide chart' },
    { id: 'pier', type: 'image', src: 'img/pier%20north.jpg', alt: 'North pier' },
    { id: 'web', type: 'image', src: 'https://example.com/dock.png', alt: 'Dock' },
  ],
};
const FILES = [
  { path: 'guide/img/chart.png', data: PNG.toString('base64') },
  { path: 'guide/img/pier north.jpg', data: JPG.toString('base64') },
];

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-bundle-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const call = async (args) => {
  const reply = await callTool({}, 'bundle', args);
  assert.equal(reply.isError, undefined, reply.content?.[0]?.text);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  return reply.structuredContent;
};

const refused = (args, words) =>
  assert.rejects(callTool({}, 'bundle', args), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams);
    assert.match(e.message, words);
    return true;
  });

test('bundle is a tool that takes doc, name and files', () => {
  const tool = TOOLS.find((t) => t.name === 'bundle');
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'name', 'files']);
});

test('a doc with two images sent as base64 gives the bytes portable-doc bundle writes for the same files', async () => {
  const dir = path.join(tmp, 'guide');
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'setup.json'), `${JSON.stringify(DOC, null, 2)}\n`);
  for (const file of FILES) fs.writeFileSync(path.join(tmp, file.path), Buffer.from(file.data, 'base64'));
  const out = path.join(tmp, 'setup.pdoc.zip');
  let stderr = '';
  const io = { stdout: () => {}, stderr: (t) => void (stderr += t), readStdin: async () => '', stdinIsTTY: true };
  assert.equal(await main(['bundle', path.join(dir, 'setup.json'), '-o', out], io), 0, stderr);
  const got = await call({ doc: DOC, name: 'guide/setup.json', files: FILES });
  assert.ok(Buffer.from(got.zip, 'base64').equals(fs.readFileSync(out)), 'the tool zip and the command zip differ');
  assert.deepEqual(got.missing, []);
  assert.deepEqual(got.notices, []);
  assert.deepEqual(got.manifest.entries.map((e) => e.name), ['doc.json', 'img/chart.png', 'img/pier north.jpg']);
  assert.equal(got.manifest.doc, 'setup.json');
  const entries = new Map(unzip(Buffer.from(got.zip, 'base64')).map((e) => [e.name, e.data]));
  assert.ok(entries.get('img/chart.png').equals(PNG));
  assert.deepEqual(JSON.parse(entries.get('manifest.json')), got.manifest);
});

test('two calls give identical bytes', async () => {
  const [a, b] = [await call({ doc: DOC, files: FILES.map((f) => ({ ...f, path: f.path.slice('guide/'.length) })) }), await call({ doc: DOC, files: [...FILES].reverse().map((f) => ({ ...f, path: f.path.slice('guide/'.length) })) })];
  assert.equal(a.zip, b.zip);
  assert.equal(a.manifest.doc, 'doc.json');
});

test('a referenced file not sent is listed in missing; addresses bundle leaves out are notices', async () => {
  const doc = { blocks: [...DOC.blocks, { id: 'up', type: 'image', src: '../outside.png', alt: 'Outside' }, { id: 'abs', type: 'image', src: '/etc/logo.png', alt: 'Logo' }] };
  const got = await call({ doc, name: 'guide/setup.json', files: FILES.slice(0, 1) });
  assert.deepEqual(got.missing, ['guide/img/pier north.jpg']);
  assert.deepEqual(got.notices.map((n) => n.href), ['../outside.png', '/etc/logo.png']);
  assert.deepEqual(got.manifest.entries.map((e) => e.name), ['doc.json', 'img/chart.png']);
});

test('a path with .., an absolute path, bad base64, a path sent twice and files over the message limit are InvalidParams', async () => {
  await refused({ doc: DOC, files: [{ path: '../img/chart.png', data: '' }] }, /files\[0\]\.path .* no \.\./);
  await refused({ doc: DOC, files: [{ path: '/img/chart.png', data: '' }] }, /files\[0\]\.path/);
  await refused({ doc: DOC, files: [{ path: 'img/chart.png', data: 'not base64!' }] }, /files\[0\]\.data is not base64/);
  await refused({ doc: DOC, files: [FILES[0], FILES[0]] }, /files\[1\]\.path .* twice/);
  const big = 'A'.repeat((Math.floor(MAX_MESSAGE_BYTES / 3) + 4) * 4);
  await refused({ doc: DOC, files: [{ path: 'a.bin', data: big }] }, /over the \d+ one MCP message carries/);
});
