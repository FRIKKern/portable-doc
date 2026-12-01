import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

const para = (id) => ({ id, type: 'paragraph', text: id });
const h2 = (text, id) => ({ ...(id ? { id } : {}), type: 'heading', level: 2, text });

const doc = {
  blocks: [
    h2('Get started'),
    para('a'),
    h2('Setup'),
    para('b'),
    h2('Setup'),
    para('c'),
    h2('Questions', 'faq'),
    para('d'),
    // A nested heading counts toward the anchors as the page renders them, so the top-level Notes is notes-2.
    { id: 'box', type: 'section', blocks: [{ type: 'heading', level: 3, text: 'Notes' }] },
    h2('Notes'),
    para('e'),
  ],
};

const at = async (id) => {
  const { from, to, next } = (await callTool({}, 'section', { doc, id })).structuredContent;
  return { from, to, next };
};
const refused = (id, pattern, d = doc) =>
  assert.rejects(callTool({}, 'section', { doc: d, id }), (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message));

test('a heading without an id is found by its anchor, with or without the #', async () => {
  assert.deepEqual(await at('get-started'), { from: 0, to: 2, next: '/blocks/2' });
  assert.deepEqual(await at('#get-started'), { from: 0, to: 2, next: '/blocks/2' });
  const reply = await callTool({}, 'section', { doc, id: '#get-started' });
  assert.deepEqual(reply.structuredContent.blocks, [h2('Get started'), para('a')]);
});

test('two headings with the same words are setup and setup-2', async () => {
  assert.deepEqual(await at('setup'), { from: 2, to: 4, next: '/blocks/4' });
  assert.deepEqual(await at('#setup-2'), { from: 4, to: 6, next: 'faq' });
});

test('next is the following heading id, its /blocks/<n> without one, and null for the last', async () => {
  assert.deepEqual(await at('faq'), { from: 6, to: 9, next: '/blocks/9' });
  assert.deepEqual(await at('/blocks/6'), { from: 6, to: 9, next: '/blocks/9' });
  assert.deepEqual(await at('notes-2'), { from: 9, to: 11, next: null });
});

test('an anchor that names no heading is InvalidParams; a block id wins over an anchor', async () => {
  // A heading with its own id has that id as its anchor, not a slug of its words.
  await refused('questions', /no top-level block "questions"; section takes a top-level heading's id, anchor or/);
  // #notes is the heading nested in box: it reads among its own siblings.
  const nested = (await callTool({}, 'section', { doc, id: '#notes' })).structuredContent;
  assert.deepEqual([nested.parent, nested.from, nested.to, nested.next], ['/blocks/8/blocks', 0, 1, null]);
  await refused('#', /no top-level block "#"/);
  await refused('setup', /"setup" is a block of type "paragraph", not a heading/, { blocks: [para('setup'), h2('Setup')] });
});
