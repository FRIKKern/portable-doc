import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { MAX_ALT, problems } from './images.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  blocks: [
    { type: 'section', blocks: [{ type: 'figure', caption: 'The pier', child: { type: 'image', src: './img/pier.png', alt: 'The pier at low tide', width: 800, height: 600 } }] },
    { type: 'image', src: 'https://example.com/IMG_1.jpg', alt: 'IMG_1.jpg', width: 640, height: 480 },
    { type: 'image', src: '/img/map.png', alt: 'A map of the harbour' },
  ],
};

const listed = async (d) => (await callTool({}, 'images', { doc: d })).structuredContent.images;

test('images is listed after concat, local and read-only, and takes doc', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'concat') + 1]?.name, 'images');
  const tool = TOOLS.find((t) => t.name === 'images');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.match(tool.description, /apply_ops/);
});

test('a nested figure, an alt that is a file name and an image with no size give three rows with their paths and problems', async () => {
  const rows = await listed(doc);
  assert.deepEqual(
    rows.map((r) => [r.path, r.type, r.problems]),
    [
      ['/blocks/0/blocks/0/child', 'image', []],
      ['/blocks/1', 'image', ['alt-file-name']],
      ['/blocks/2', 'image', ['no-size']],
    ],
  );
  assert.deepEqual(rows[0], { path: '/blocks/0/blocks/0/child', type: 'image', src: './img/pier.png', alt: 'The pier at low tide', width: 800, height: 600, problems: [] });
  assert.equal(rows[2].width, null);
  assert.deepEqual(await listed(doc.blocks), rows, 'a blocks array is a doc too');
});

test('no alt, a long alt and unsafe srcs are named; a field-image is never no-size', () => {
  const row = (r) => problems({ type: 'image', src: 'a.png', alt: 'A boat', width: 1, height: 1, ...r });
  assert.deepEqual(row({ alt: '  ' }), ['no-alt']);
  assert.deepEqual(row({ alt: 'word '.repeat(MAX_ALT / 5 + 1) }), ['alt-too-long']);
  for (const src of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/a.png', '', '//cdn.example.com/a.png']) assert.deepEqual(row({ src }), ['unsafe-src'], src);
  for (const src of ['https://example.com/a.png', 'http://example.com/a.png', '../a.png', '/img/a.png', 'data:image/png;base64,AAAA']) assert.deepEqual(row({ src }), [], src);
  assert.deepEqual(problems({ type: 'field-image', src: 'https://example.com/a.png', alt: 'Logo', width: null, height: null }), []);
});

test('a doc without images gives an empty list; a doc that is not a doc is InvalidParams', async () => {
  assert.deepEqual(await listed({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'No pictures.' }] }] }), []);
  await assert.rejects(callTool({}, 'images', { doc: 'nope' }), (e) => e.code === ErrorCode.InvalidParams);
});
