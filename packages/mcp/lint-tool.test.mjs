import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { lint } from '../cli/commands/lint.js';
import { TOOLS, callTool } from './tools.js';

const fuel = 'https://example.com/fuel';
// h2 then h4, an image with blank alt, a link with no words and an empty paragraph.
const bad = {
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Tides' }] },
    { type: 'heading', level: 4, content: [{ type: 'text', value: 'Spring tides' }] },
    { type: 'image', src: '/img/harbour.jpg', alt: ' ' },
    { type: 'paragraph', content: [{ type: 'link', href: fuel, children: [] }] },
    { type: 'paragraph', content: [] },
  ],
};
const clean = {
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Tides' }] },
    { type: 'heading', level: 3, content: [{ type: 'text', value: 'Spring tides' }] },
    { type: 'image', src: '/img/harbour.jpg', alt: 'The harbour at dawn' },
    { type: 'paragraph', content: [{ type: 'link', href: fuel, children: [{ type: 'text', value: 'Fuel dock' }] }] },
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('lint is listed after validate, local, read-only and idempotent, and takes doc', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'validate') + 1]?.name, 'lint');
  const tool = TOOLS.find((t) => t.name === 'lint');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
});

test('lint tool gives the four problems the CLI lists, each at a path apply_ops can edit', async () => {
  const reply = await callTool({}, 'lint', { doc: bad });
  assert.equal(reply.isError, undefined);
  const { problems } = reply.structuredContent;
  assert.deepEqual(problems, lint(bad.blocks));
  assert.deepEqual(problems.map((p) => [p.rule, p.path]), [
    ['heading-jump', '/blocks/1'],
    ['image-alt', '/blocks/2'],
    ['link-words', '/blocks/3'],
    ['empty-paragraph', '/blocks/4'],
  ]);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  // A blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'lint', { doc: bad.blocks })).structuredContent, { problems });
});

test('a clean doc gives no problems', async () => {
  assert.deepEqual((await callTool({}, 'lint', { doc: clean })).structuredContent, { problems: [] });
  assert.deepEqual((await callTool({}, 'lint', { doc: { blocks: [] } })).structuredContent, { problems: [] });
});

test('a doc that is not a doc, or a missing doc, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'lint', { doc: 'x' }), invalid(/doc must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'lint', {}), invalid(/lint needs doc/));
  await assert.rejects(callTool({}, 'lint', { doc: bad, extra: 1 }), invalid(/lint takes no argument "extra"; it takes doc/));
});
