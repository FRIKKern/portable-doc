import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { getPrompt, listPrompts } from './prompts.js';
import { TOOLS } from './tools.js';

const DOC = '{"blocks":[{"id":"h","type":"heading","level":1,"content":[{"type":"text","value":"Hello"}]}]}';

test('prompts/list holds summarize_doc taking a required doc and an optional length', () => {
  const summarize = listPrompts().prompts.find((p) => p.name === 'summarize_doc');
  assert.ok(summarize, 'summarize_doc is listed');
  assert.deepEqual(summarize.arguments.map(({ name, required }) => ({ name, required })), [{ name: 'doc', required: true }, { name: 'length', required: false }]);
});

test('summarize_doc holds the doc, names stats, outline and section in order, each a tool, and about 100 words', () => {
  const { messages } = getPrompt('summarize_doc', { doc: DOC });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, 'user');
  const text = messages[0].content.text;
  assert.ok(text.includes(DOC), 'the message holds the doc');
  const named = [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const order = ['stats', 'outline', 'section'].map((name) => named.indexOf(name));
  assert.ok(order.every((i) => i >= 0), `names each step's tool: ${named.join(', ')}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'in order');
  const tools = new Set(TOOLS.map((t) => t.name));
  for (const name of named) assert.ok(tools.has(name), `summarize_doc names ${name}, not a tool`);
  assert.match(text, /about 100 words/);
  assert.match(text, /excerpt/);
});

test('a length of 50 says about 50 words', () => {
  const text = getPrompt('summarize_doc', { doc: DOC, length: '50' }).messages[0].content.text;
  assert.match(text, /about 50 words/);
  assert.doesNotMatch(text, /about 100 words/);
});

test('a missing or blank doc is InvalidParams naming it', () => {
  for (const args of [{}, { doc: '' }, { doc: '  \n' }, { length: '50' }]) {
    assert.throws(() => getPrompt('summarize_doc', args), (e) => e.code === ErrorCode.InvalidParams && e.message.includes('"doc"'));
  }
});
