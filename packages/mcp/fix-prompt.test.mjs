import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { getPrompt, listPrompts } from './prompts.js';
import { TOOLS } from './tools.js';

const DOC = '{"blocks":[{"_type":"heading","text":"Old name"}]}';

test('prompts/list holds fix_doc taking one required doc', () => {
  const fix = listPrompts().prompts.find((p) => p.name === 'fix_doc');
  assert.ok(fix, 'fix_doc is listed');
  assert.deepEqual(fix.arguments.map(({ name, required }) => ({ name, required })), [{ name: 'doc', required: true }]);
});

test('fix_doc holds the doc and names upgrade, validate, explain, apply_ops in order, each a tool', () => {
  const { messages } = getPrompt('fix_doc', { doc: DOC });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, 'user');
  const text = messages[0].content.text;
  assert.ok(text.includes(DOC), 'the message holds the doc');
  const named = [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const order = ['upgrade', 'validate', 'explain', 'apply_ops'].map((name) => named.indexOf(name));
  assert.ok(order.every((i) => i >= 0), `names each step's tool: ${named.join(', ')}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'in order');
  assert.match(text, /diff: true/);
  const tools = new Set(TOOLS.map((t) => t.name));
  for (const name of named) assert.ok(tools.has(name), `fix_doc names ${name}, not a tool`);
});

test('a missing or blank doc is InvalidParams naming it', () => {
  for (const args of [undefined, {}, { doc: '' }, { doc: '  \n' }]) {
    assert.throws(() => getPrompt('fix_doc', args), (e) => e.code === ErrorCode.InvalidParams && e.message.includes('"doc"'));
  }
});
