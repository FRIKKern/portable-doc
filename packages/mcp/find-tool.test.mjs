import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { MAX_MATCHES, SNIPPET_LENGTH, snippet } from './find.js';
import { TOOLS, callTool } from './tools.js';

const DOC = {
  blocks: [
    { id: 'plan', type: 'heading', level: 2, text: 'Plan' },
    { id: 'steps', type: 'list', items: [{ text: 'Intro', children: [{ id: 'price', type: 'paragraph', text: 'Our PRICING is fair.' }] }, 'Ship'] },
    { id: 'other', type: 'paragraph', text: 'Nothing here.' },
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('find is listed, local, read-only and idempotent, and takes doc and text', () => {
  const tool = TOOLS.find((t) => t.name === 'find');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'text']);
});

test('finds a nested list item block by a word', async () => {
  const reply = await callTool({}, 'find', { doc: DOC, text: 'pricing' });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  assert.deepEqual(JSON.parse(reply.content[0].text), out);
  // The list holds the paragraph's words too; the paragraph is the block to edit.
  assert.deepEqual(out.matches.map((m) => [m.id, m.type, m.path]), [['steps', 'list', '/blocks/1'], ['price', 'paragraph', '/blocks/1/items/0/children/0']]);
  assert.deepEqual(out.matches[1], { id: 'price', type: 'paragraph', path: '/blocks/1/items/0/children/0', snippet: 'Our PRICING is fair.' });
  assert.equal(Object.hasOwn(out, 'more'), false);
  // Words across a space, any case; a blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'find', { doc: DOC.blocks, text: 'is  FAIR' })).structuredContent, out);
  assert.deepEqual((await callTool({}, 'find', { doc: DOC, text: 'nowhere' })).structuredContent, { matches: [] });
});

test('an empty text is InvalidParams', async () => {
  for (const text of ['', '   ']) await assert.rejects(callTool({}, 'find', { doc: DOC, text }), invalid(/text must hold some words/));
  await assert.rejects(callTool({}, 'find', { doc: DOC, text: 3 }), invalid(/text must be a string/));
  await assert.rejects(callTool({}, 'find', { doc: DOC }), invalid(/find needs text/));
  await assert.rejects(callTool({}, 'find', { doc: 'x', text: 'a' }), invalid(/doc must be an object with a blocks array/));
});

test(`at most ${MAX_MATCHES} matches, with more counting the rest`, async () => {
  const blocks = Array.from({ length: MAX_MATCHES + 50 }, (_, i) => ({ id: `p${i}`, type: 'paragraph', text: `word ${i}` }));
  const out = (await callTool({}, 'find', { doc: { blocks }, text: 'word' })).structuredContent;
  assert.equal(out.matches.length, MAX_MATCHES);
  assert.equal(out.matches.at(-1).id, `p${MAX_MATCHES - 1}`);
  assert.equal(out.more, 50);
});

test('a snippet keeps the hit and never splits an emoji', () => {
  const text = `${'a'.repeat(30)}hit${'👍🏽'.repeat(100)}`;
  const cut = snippet(text, 30);
  assert.match(cut, /^…a{20}hit/);
  assert.match(cut, /👍🏽…$/);
  assert.equal([...new Intl.Segmenter().segment(cut.slice(1, -1))].length, SNIPPET_LENGTH);
  assert.equal(snippet('short text', 6), 'short text');
});
