import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const doc = {
  blocks: [
    { type: 'image', src: './img/harbour.png', alt: 'The harbour', width: 640, height: 480 },
    { type: 'section', blocks: [{ type: 'figure', caption: 'Map', child: { type: 'image', src: 'maps/pier.png', alt: 'Pier map' } }] },
    { type: 'image', src: '../outside.png', alt: 'Outside' },
    { type: 'paragraph', content: [{ type: 'link', href: '/etc/passwd', children: [{ type: 'text', value: 'passwords' }] }, { type: 'link', href: '#top', children: [{ type: 'text', value: 'top' }] }] },
    { type: 'image', src: 'https://example.com/tide.jpg', alt: 'Tide' },
    { type: 'image', src: PNG, alt: 'Dot' },
    { type: 'embed', target: 'parts/../../notes.json' },
  ],
};

// Every way a tool could read a file throws while `run` runs.
async function readingNothing(run) {
  const names = ['readFileSync', 'readFile', 'statSync', 'stat', 'existsSync', 'openSync', 'open', 'readdirSync', 'readdir', 'lstatSync', 'createReadStream'];
  const saved = names.map((n) => [n, fs[n]]);
  const touched = [];
  for (const n of names) fs[n] = (...a) => { touched.push(`${n}(${a[0]})`); throw new Error(`read ${a[0]}`); };
  syncBuiltinESMExports();
  try {
    return { reply: await run(), touched };
  } finally {
    for (const [n, f] of saved) fs[n] = f;
    syncBuiltinESMExports();
  }
}

test('assets is listed after images, local and read-only, and takes doc and an optional name', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'images') + 1]?.name, 'assets');
  const tool = TOOLS.find((t) => t.name === 'assets');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'name']);
});

test('two local images, ../outside.png, a /etc/passwd link, a web and a data: image each get their kind and inside; no file is read', async () => {
  const { reply, touched } = await readingNothing(() => callTool({}, 'assets', { doc }));
  assert.deepEqual(touched, []);
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, {
    assets: [
      { path: '/blocks/0', kind: 'image', ref: './img/harbour.png', inside: true },
      { path: '/blocks/1/blocks/0/child', kind: 'image', ref: 'maps/pier.png', inside: true },
      { path: '/blocks/2', kind: 'image', ref: '../outside.png', inside: false },
      { path: '/blocks/3', kind: 'paragraph', ref: '/etc/passwd', inside: false },
      { path: '/blocks/4', kind: 'image', ref: 'https://example.com/tide.jpg', inside: null },
      { path: '/blocks/5', kind: 'image', ref: PNG, inside: null },
      { path: '/blocks/6', kind: 'embed', ref: 'parts/../../notes.json', inside: false },
    ],
  });
});

test('name places the doc: ../ that stays under the project but leaves the doc\'s folder is outside', async () => {
  const nested = { blocks: [{ type: 'image', src: '../shared/logo.png', alt: 'Logo' }, { type: 'image', src: 'a/../b.png', alt: 'B' }, { type: 'video', src: 'file:///tmp/v.mp4' }] };
  const reply = await callTool({}, 'assets', { doc: nested, name: 'guide/setup.json' });
  assert.deepEqual(reply.structuredContent.assets.map((r) => [r.kind, r.inside]), [['image', false], ['image', true], ['video', false]]);
  for (const name of ['/abs/doc.json', '../up.json', 'a\\b.json', '']) {
    await assert.rejects(callTool({}, 'assets', { doc, name }), (e) => e.code === ErrorCode.InvalidParams);
  }
});

test("the images command's output is unchanged beside assets", async () => {
  const reply = await callTool({}, 'images', { doc });
  assert.deepEqual(
    reply.structuredContent.images.map((r) => [r.path, r.type, r.src, r.problems]),
    [
      ['/blocks/0', 'image', './img/harbour.png', []],
      ['/blocks/1/blocks/0/child', 'image', 'maps/pier.png', ['no-size']],
      ['/blocks/2', 'image', '../outside.png', ['no-size']],
      ['/blocks/4', 'image', 'https://example.com/tide.jpg', ['no-size']],
      ['/blocks/5', 'image', PNG, ['no-size']],
    ],
  );
});
