import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { stats } from '../cli/commands/stats.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour guide' },
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Read the ' },
        { type: 'text', value: 'tide tables', marks: [{ type: 'link', href: 'https://example.com/tides' }] },
        { type: 'text', value: ' first.' },
      ],
    },
    { type: 'heading', level: 2, text: 'Fuel' },
    { type: 'image', src: 'https://example.com/dock.png', alt: 'The fuel dock' },
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('stats is listed after links, local, read-only and idempotent, and takes doc or docs', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'links') + 1]?.name, 'stats');
  const tool = TOOLS.find((t) => t.name === 'stats');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, []);
  assert.ok(Object.hasOwn(tool.inputSchema.properties, 'docs'));
});

test('stats tool counts a two-heading doc as the CLI does', async () => {
  const reply = await callTool({}, 'stats', { doc });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  // The same counts as portable-doc stats --json prints them, without its file.
  assert.deepEqual(out, JSON.parse(JSON.stringify(stats(doc))));
  assert.equal(out.blocks, 4);
  assert.deepEqual(out.types, { heading: 2, image: 1, paragraph: 1 });
  assert.equal(out.headings, 2);
  assert.equal(out.links, 1);
  assert.equal(out.images, 1);
  assert.equal(out.minutes, 1);
  assert.ok(out.words > 0);
  assert.deepEqual(JSON.parse(reply.content[0].text), out);
  // A blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'stats', { doc: doc.blocks })).structuredContent, out);
});

test('a doc with no blocks gives zeros', async () => {
  assert.deepEqual((await callTool({}, 'stats', { doc: { blocks: [] } })).structuredContent, {
    blocks: 0,
    types: {},
    words: 0,
    headings: 0,
    links: 0,
    images: 0,
    minutes: 0,
  });
});

test('a doc that is not a doc, or a missing doc, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'stats', { doc: 'x' }), invalid(/doc must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'stats', {}), invalid(/stats needs doc/));
  await assert.rejects(callTool({}, 'stats', { doc, extra: 1 }), invalid(/stats takes no argument "extra"; it takes doc/));
});
