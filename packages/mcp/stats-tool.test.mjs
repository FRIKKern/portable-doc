import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { stats } from '../cli/commands/stats.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  title: 'Guide',
  blocks: [
    { id: 'h1', type: 'heading', level: 1, text: 'Getting started' },
    { id: 'p1', type: 'paragraph', content: [{ type: 'text', value: 'Read the ' }, { type: 'text', value: 'docs', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] }, { type: 'text', value: ' first.' }] },
    { id: 'h2', type: 'heading', level: 2, text: 'Next steps' },
    { id: 'c1', type: 'callout', tone: 'info', text: 'Ask for help.' },
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('stats is local, read-only and idempotent, and takes doc', () => {
  const tool = TOOLS.find((t) => t.name === 'stats');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc']);
});

test('stats tool counts a two-heading doc as the CLI does', async () => {
  const reply = await callTool({}, 'stats', { doc });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  assert.deepEqual(out, stats(doc));
  assert.equal(out.blocks, 4);
  assert.equal(out.headings, 2);
  assert.equal(out.links, 1);
  assert.deepEqual({ ...out.types }, { callout: 1, heading: 2, paragraph: 1 });
  assert.deepEqual(JSON.parse(reply.content[0].text), JSON.parse(JSON.stringify(stats(doc))));
  // A blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'stats', { doc: doc.blocks })).structuredContent, out);
});

test('a doc that is not a doc, or no doc, is InvalidParams as for diff', async () => {
  await assert.rejects(callTool({}, 'stats', { doc: 'x' }), invalid(/\bdoc must be an object with a blocks array, or a blocks array, got "x"$/));
  await assert.rejects(callTool({}, 'stats', { doc: { title: 'no blocks' } }), invalid(/got no blocks$/));
  await assert.rejects(callTool({}, 'stats', {}), invalid(/stats needs doc/));
  await assert.rejects(callTool({}, 'stats', { doc, json: true }), invalid(/stats takes no argument "json"; it takes doc/));
});
