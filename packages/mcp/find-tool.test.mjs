import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { MAX_MATCHES, SNIPPET_LENGTH } from './find.js';
import { TOOLS, callTool } from './tools.js';

const t = (value) => [{ type: 'text', value }];
const para = (id, value) => ({ id, type: 'paragraph', content: t(value) });
const doc = {
  blocks: [
    { id: 'h-plans', type: 'heading', level: 1, content: t('Plans') },
    { id: 'l-tiers', type: 'list', items: [{ content: t('Tiers'), children: [para('p-price', 'Our Pricing is fair')] }] },
    para('p-other', 'Nothing here.'),
  ],
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};
const loneSurrogate = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

test('find is listed, local, read-only and idempotent, and takes doc and text', () => {
  const tool = TOOLS.find((x) => x.name === 'find');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'text']);
});

test('finds a nested list item block by a word', async () => {
  const reply = await callTool({}, 'find', { doc, text: 'PRICING' });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  // The list holds the paragraph, so it matches too; the paragraph's own path is the one to edit.
  assert.deepEqual(out.matches.map((m) => [m.id, m.type, m.path]), [
    ['l-tiers', 'list', '/blocks/1'],
    ['p-price', 'paragraph', '/blocks/1/items/0/children/0'],
  ]);
  assert.equal(out.matches[1].snippet, 'Our Pricing is fair');
  assert.equal(Object.hasOwn(out, 'more'), false);
  assert.deepEqual(JSON.parse(reply.content[0].text), out);
  // Case and runs of spaces do not matter, and a blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'find', { doc: doc.blocks, text: '  pricing   IS ' })).structuredContent, out);
  assert.deepEqual((await callTool({}, 'find', { doc, text: 'missing' })).structuredContent, { matches: [] });
});

test('an empty text is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'find', { doc, text: '' }), invalid(/text must hold some words/));
  await assert.rejects(callTool({}, 'find', { doc, text: '  \n ' }), invalid(/text must hold some words/));
  await assert.rejects(callTool({}, 'find', { doc, text: 3 }), invalid(/text must be a string/));
  await assert.rejects(callTool({}, 'find', { doc }), invalid(/find needs text/));
  await assert.rejects(callTool({}, 'find', { doc: 'x', text: 'a' }), invalid(/doc must be an object with a blocks array/));
});

test(`at most ${MAX_MATCHES} matches, and more counts the rest`, async () => {
  const many = Array.from({ length: MAX_MATCHES + 5 }, (_, i) => para(`p${i}`, `price ${i}`));
  const out = (await callTool({}, 'find', { doc: many, text: 'price' })).structuredContent;
  assert.equal(out.matches.length, MAX_MATCHES);
  assert.equal(out.matches.at(-1).id, `p${MAX_MATCHES - 1}`);
  assert.equal(out.more, 5);
});

test('a snippet is a window around the first hit that never splits an emoji', async () => {
  for (const emoji of ['😀', '👨‍👩‍👧']) {
    const text = `${emoji.repeat(60)} pricing ${emoji.repeat(60)}`;
    const [match] = (await callTool({}, 'find', { doc: [para('p', text)], text: 'pricing' })).structuredContent.matches;
    assert.ok(match.snippet.length <= SNIPPET_LENGTH, emoji);
    assert.match(match.snippet, / pricing /, emoji);
    assert.doesNotMatch(match.snippet, loneSurrogate, emoji);
    assert.ok(match.snippet.startsWith(emoji) && match.snippet.endsWith(emoji), emoji);
  }
});
