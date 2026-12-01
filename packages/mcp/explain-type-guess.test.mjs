// A block with no type gets a guess from its own fields, so an agent adds the type it meant.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const told = async (doc, path) => {
  const { explanations } = (await callTool({}, 'validate', { doc, explain: true })).structuredContent;
  const found = explanations.find((e) => e.path === path);
  assert.ok(found, `an explanation at ${path}`);
  return found.text;
};

test('src and alt suggest image', async () => {
  const text = await told({ blocks: [{ src: 'a.png', alt: 'A' }] }, '/blocks/0/type');
  assert.match(text, /type is required\. Did you mean type "image"\? Refused when /);
  assert.match(await told([{ src: 'a.png', alt: 'A' }], '/0/type'), /Did you mean type "image"\?/);
});

test('rows and head suggest table, nested ones too', async () => {
  assert.match(await told({ blocks: [{ rows: [], head: [] }] }, '/blocks/0/type'), /Did you mean type "table"\?/);
  const nested = { blocks: [{ type: 'section', blocks: [{ rows: [], head: [] }] }] };
  assert.match(await told(nested, '/blocks/0/blocks/0/type'), /Did you mean type "table"\?/);
});

test('fields no type has, only shared ones, or a tie add no hint', async () => {
  assert.doesNotMatch(await told({ blocks: [{ zzz: 1 }] }, '/blocks/0/type'), /Did you mean/);
  assert.doesNotMatch(await told({ blocks: [{ id: 'a' }] }, '/blocks/0/type'), /Did you mean/);
  assert.doesNotMatch(await told({ blocks: [{ src: 'a.mp4' }] }, '/blocks/0/type'), /Did you mean/);
});

test('an inline node without a type gets no block type guess', async () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ src: 'a.png', alt: 'A' }] }] };
  assert.doesNotMatch(await told(doc, '/blocks/0/content/0/type'), /Did you mean/);
});

test('an unknown_block_type error still gets its nearest type', async () => {
  assert.match(await told({ blocks: [{ type: 'parapraph', text: 'x' }] }, '/blocks/0/type'), /Did you mean paragraph\?/);
});
