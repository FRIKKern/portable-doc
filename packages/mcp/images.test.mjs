import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { isSafeSrc } from './images.js';
import { TOOLS, callTool } from './tools.js';

const image = (src, extra = {}) => ({ type: 'image', src, alt: 'The harbour at dawn', ...extra });
const SIZE = { width: 640, height: 480 };

const doc = {
  blocks: [
    { type: 'section', blocks: [{ type: 'paragraph', text: 'Inside.' }, { type: 'figure', caption: 'Map', child: image('./img/map.png', SIZE) }] },
    image('https://example.com/a.jpg', { ...SIZE, alt: 'IMG_1.jpg' }),
    image('img/b.png'),
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('images is listed after concat, local, read-only and idempotent, takes doc or docs and says to fix with apply_ops', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'concat') + 1]?.name, 'images');
  const tool = TOOLS.find((t) => t.name === 'images');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, []);
  assert.ok(Object.hasOwn(tool.inputSchema.properties, 'docs'));
  assert.match(tool.description, /one apply_ops edit to the block at its path/);
});

test('a nested figure, an image with a file name for alt and one with no size give three rows with their paths and problems', async () => {
  const reply = await callTool({}, 'images', { doc });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, {
    images: [
      { path: '/blocks/0/blocks/1/child', type: 'image', src: './img/map.png', alt: 'The harbour at dawn', width: 640, height: 480, problems: [] },
      { path: '/blocks/1', type: 'image', src: 'https://example.com/a.jpg', alt: 'IMG_1.jpg', width: 640, height: 480, problems: ['alt-filename'] },
      { path: '/blocks/2', type: 'image', src: 'img/b.png', alt: 'The harbour at dawn', width: null, height: null, problems: ['no-size'] },
    ],
  });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('no alt, alt over 150 characters, one missing side and an unsafe src are each named', async () => {
  const blocks = [
    image('javascript:alert(1)', { ...SIZE, alt: '' }),
    image('/img/c.png', { alt: 'a'.repeat(151), width: 640 }),
    { type: 'field-image', label: 'Cover', value: '//evil.example/c.gif' },
  ];
  const rows = (await callTool({}, 'images', { doc: blocks })).structuredContent.images;
  assert.deepEqual(
    rows.map((r) => [r.path, r.problems]),
    [
      ['/blocks/0', ['no-alt', 'unsafe-src']],
      ['/blocks/1', ['alt-long', 'no-size']],
      ['/blocks/2', ['unsafe-src']],
    ],
  );
});

test('a src is safe when it is http, https, data:image or a relative path, and not otherwise', () => {
  for (const src of ['https://example.com/a.png', 'HTTP://example.com/a.png', './a.png', '../a.png', 'img/a.png', '/img/a.png', 'data:image/png;base64,AAAA']) assert.equal(isSafeSrc(src), true, src);
  for (const src of ['', ' ', 'javascript:alert(1)', 'java\tscript:alert(1)', '\x01javascript:x', 'data:text/html,<b>', '//evil.example/a.png', '/\\evil.example/a.png', 'file:///etc/a.png']) assert.equal(isSafeSrc(src), false, JSON.stringify(src));
});

test('a doc without images gives an empty list; a doc that is not a doc is InvalidParams', async () => {
  assert.deepEqual((await callTool({}, 'images', { doc: { blocks: [{ type: 'paragraph', text: 'Hi' }] } })).structuredContent, { images: [] });
  await assert.rejects(callTool({}, 'images', { doc: 'x' }), invalid(/doc must be an object with a blocks array/));
  await assert.rejects(callTool({}, 'images', { doc: [], extra: 1 }), invalid(/images takes no argument "extra"/));
});
