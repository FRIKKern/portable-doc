// Content written as a plain string gets the inline node shape, so an agent fixes it in one step.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const told = async (doc, path) => {
  const { explanations } = (await callTool({}, 'validate', { doc, explain: true })).structuredContent;
  const found = explanations.find((e) => e.path === path);
  assert.ok(found, `an explanation at ${path}`);
  assert.equal(found.code, 'wrong_field_type');
  return found.text;
};

test('a paragraph whose content is a string shows the inline shape with its words', async () => {
  const text = await told({ blocks: [{ type: 'paragraph', content: 'Hello there' }] }, '/blocks/0/content');
  assert.ok(text.includes('content takes inline nodes: [{ "type": "text", "value": "Hello there" }], or put the words in text. Refused when '), text);
});

test('a long string is cut at 40 characters', async () => {
  const long = 'a'.repeat(100);
  const text = await told([{ type: 'paragraph', content: long }], '/0/content');
  assert.ok(text.includes(`"value": "${'a'.repeat(40)}…" }]`), text);
});

test('a cut never splits an emoji', async () => {
  const text = await told([{ type: 'paragraph', content: `${'a'.repeat(39)}😀 and more` }], '/0/content');
  assert.ok(text.includes(`"value": "${'a'.repeat(39)}…" }]`), text);
});

test('a card body paragraph gets the same hint', async () => {
  const doc = { blocks: [{ type: 'card', slots: { body: [{ type: 'paragraph', content: 'Hi' }] } }] };
  assert.match(await told(doc, '/blocks/0/slots/body/0/content'), /content takes inline nodes: \[\{ "type": "text", "value": "Hi" \}\]/);
});

test('content of another wrong type reads as before', async () => {
  const text = await told({ blocks: [{ type: 'paragraph', content: 5 }] }, '/blocks/0/content');
  assert.doesNotMatch(text, /inline nodes/);
});
