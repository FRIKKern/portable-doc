// The assets tool: every file a doc references, each with whether it stays inside the doc's folder,
// from the paths alone. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { images } from '../cli/commands/images.js';
import { TOOLS, callTool } from './tools.js';

const call = async (args) => {
  const reply = await callTool({}, 'assets', args);
  assert.equal(reply.isError, undefined);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  return reply.structuredContent.assets;
};

const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see ', marks: [{ type: 'link', href }] }] });

const DOC = {
  blocks: [
    { id: 'chart', type: 'image', src: './img/chart.png', alt: 'Chart' },
    { id: 'fig', type: 'figure', caption: 'Map', child: { id: 'map', type: 'image', src: 'img/map%20big.png?v=2', alt: 'Map' } },
    { id: 'up', type: 'image', src: '../outside.png', alt: 'Outside' },
    { id: 'pw', ...linked('/etc/passwd') },
    { id: 'web', type: 'image', src: 'https://example.com/a.png', alt: 'Web' },
    { id: 'raw', type: 'image', src: 'data:image/png;base64,iVBORw0KGgo=', alt: 'Raw' },
    { id: 'page', type: 'embed', target: 'notes/other.json' },
    { id: 'tides', type: 'chart', kind: 'line', query: { src: 'data/tides.csv' }, series: [] },
    { id: 'own', ...linked('#chart') },
    { id: 'mail', ...linked('mailto:office@example.com') },
    { id: 'sneak', type: 'image', src: 'img/../../../secret.png', alt: 'Sneak' },
  ],
};

test('assets is listed, local and read-only, and takes doc and an optional name', () => {
  const tool = TOOLS.find((t) => t.name === 'assets');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'name']);
});

test('each reference is listed with its kind, and inside says whether it stays in the doc folder', async () => {
  assert.deepEqual(await call({ doc: DOC }), [
    { path: '/blocks/0', kind: 'image', ref: './img/chart.png', file: 'img/chart.png', inside: true },
    { path: '/blocks/1/child', kind: 'image', ref: 'img/map%20big.png?v=2', file: 'img/map big.png', inside: true },
    { path: '/blocks/2', kind: 'image', ref: '../outside.png', file: '../outside.png', inside: false },
    { path: '/blocks/3', kind: 'paragraph', ref: '/etc/passwd', file: '/etc/passwd', inside: false },
    { path: '/blocks/4', kind: 'image', ref: 'https://example.com/a.png', file: null, inside: null },
    { path: '/blocks/5', kind: 'image', ref: 'data:image/png;base64,iVBORw0KGgo=', file: null, inside: null },
    { path: '/blocks/6', kind: 'embed', ref: 'notes/other.json', file: 'notes/other.json', inside: true },
    { path: '/blocks/7', kind: 'chart', ref: 'data/tides.csv', file: 'data/tides.csv', inside: true },
    { path: '/blocks/9', kind: 'paragraph', ref: 'mailto:office@example.com', file: null, inside: false },
    { path: '/blocks/10', kind: 'image', ref: 'img/../../../secret.png', file: '../../secret.png', inside: false },
  ]);
});

test('name places each file from the doc folder; a parent folder file is still outside', async () => {
  const doc = { blocks: [{ type: 'image', src: 'a.png' }, { type: 'image', src: '../shared/b.png' }, { type: 'image', src: '..\\c.png' }] };
  assert.deepEqual(
    (await call({ doc, name: 'guide/setup.json' })).map(({ file, inside }) => [file, inside]),
    [['guide/a.png', true], ['shared/b.png', false], ['c.png', false]],
  );
});

test('no file is read and no address is fetched', async (t) => {
  const reads = ['readFileSync', 'statSync', 'lstatSync', 'existsSync', 'openSync', 'readdirSync', 'accessSync', 'realpathSync'].map((name) => t.mock.method(fs, name));
  const promises = ['readFile', 'stat', 'open', 'access'].map((name) => t.mock.method(fs.promises, name));
  const fetched = t.mock.method(globalThis, 'fetch');
  await call({ doc: DOC });
  for (const m of [...reads, ...promises, fetched]) assert.equal(m.mock.callCount(), 0);
});

test('a name that is not a relative .json file name, or a doc that is not a doc, is InvalidParams', async () => {
  for (const name of ['/abs/doc.json', '../up.json', 'guide\\doc.json', 'notes.md']) {
    await assert.rejects(callTool({}, 'assets', { doc: DOC, name }), (e) => e.code === ErrorCode.InvalidParams && /name must be a relative/.test(e.message));
  }
  await assert.rejects(callTool({}, 'assets', { doc: { title: 'x' } }), (e) => e.code === ErrorCode.InvalidParams);
});

test('the images command lists the same rows it did before the walk was shared', () => {
  const blocks = [
    { id: 'a', type: 'image', src: 'a.png', alt: 'A', width: 10, height: '' },
    { id: 'f', type: 'figure', src: 'f.png', caption: 'F', child: { type: 'image', src: 'c.png' } },
    { id: 'g', type: 'figure', alt: 'G', child: { type: 'image', src: 'd.png', alt: 'D' } },
    { id: 's', type: 'field-image', label: 'S', value: ' s.png ', width: 5 },
    { id: 'j', type: 'field-image', value: '{"url":"j.png"}' },
    { id: 'o', type: 'field-image', value: { src: 'o.png' } },
  ];
  assert.deepEqual(images(blocks).map(({ block, ...row }) => row), [
    { path: '/blocks/0', type: 'image', src: 'a.png', alt: 'A', width: 10, height: null },
    { path: '/blocks/1', type: 'figure', src: 'f.png', alt: 'F', width: null, height: null },
    { path: '/blocks/1/child', type: 'image', src: 'c.png', alt: '', width: null, height: null },
    { path: '/blocks/2/child', type: 'image', src: 'd.png', alt: 'D', width: null, height: null },
    { path: '/blocks/3', type: 'field-image', src: 's.png', alt: 'S', width: null, height: null },
    { path: '/blocks/4', type: 'field-image', src: 'j.png', alt: '', width: null, height: null },
    { path: '/blocks/5', type: 'field-image', src: 'o.png', alt: '', width: null, height: null },
  ]);
});
