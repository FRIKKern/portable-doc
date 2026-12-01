import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { getPrompt, listPrompts } from './prompts.js';
import { TOOLS } from './tools.js';

const DOC = '{"blocks":[{"id":"h","type":"heading","level":2,"content":[{"type":"text","value":"Hello"}]}]}';

test('prompts/list holds translate_doc taking a required doc and language', () => {
  const translate = listPrompts().prompts.find((p) => p.name === 'translate_doc');
  assert.ok(translate, 'translate_doc is listed');
  assert.deepEqual(translate.arguments.map(({ name, required }) => ({ name, required })), [{ name: 'doc', required: true }, { name: 'language', required: true }]);
});

test('translate_doc holds the doc and language, names set-text inside apply_ops, then validate and render, each a tool', () => {
  const { messages } = getPrompt('translate_doc', { doc: DOC, language: 'Norwegian' });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, 'user');
  const text = messages[0].content.text;
  assert.ok(text.includes(DOC), 'the message holds the doc');
  assert.ok(text.includes('Norwegian'), 'the message holds the language');
  const step = text.split('\n').find((line) => line.includes('`apply_ops`'));
  assert.ok(step && step.includes('set-text'), 'the apply_ops step names set-text');
  const named = [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const order = ['apply_ops', 'validate', 'render'].map((name) => named.indexOf(name));
  assert.ok(order.every((i) => i >= 0), `names each step's tool: ${named.join(', ')}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'in order');
  const tools = new Set(TOOLS.map((t) => t.name));
  for (const name of named) assert.ok(tools.has(name), `translate_doc names ${name}, not a tool`);
});

test('a missing or blank doc or language is InvalidParams naming it', () => {
  for (const args of [{ language: 'Norwegian' }, { doc: '  ', language: 'Norwegian' }]) {
    assert.throws(() => getPrompt('translate_doc', args), (e) => e.code === ErrorCode.InvalidParams && e.message.includes('"doc"'));
  }
  for (const language of [undefined, '', '  \n']) {
    assert.throws(() => getPrompt('translate_doc', { doc: DOC, language }), (e) => e.code === ErrorCode.InvalidParams && e.message.includes('"language"'));
  }
});
