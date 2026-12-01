import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { getPrompt, listPrompts } from './prompts.js';
import { TOOLS } from './tools.js';

const DOC = '{"blocks":[{"id":"h","type":"heading","level":2,"content":[{"type":"text","value":"Install"}]}]}';
const ARGS = { doc: DOC, section: '#install', request: 'Add a step for Windows' };

test('prompts/list holds edit_section taking a required doc, section and request', () => {
  const edit = listPrompts().prompts.find((p) => p.name === 'edit_section');
  assert.ok(edit, 'edit_section is listed');
  assert.deepEqual(edit.arguments.map(({ name, required }) => ({ name, required })), [
    { name: 'doc', required: true },
    { name: 'section', required: true },
    { name: 'request', required: true },
  ]);
});

test('edit_section holds the doc, section and request, and names section, apply_ops, validate and render in order, each a tool', () => {
  const { messages } = getPrompt('edit_section', ARGS);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, 'user');
  const text = messages[0].content.text;
  for (const value of Object.values(ARGS)) assert.ok(text.includes(value), `the message holds ${value}`);
  const named = [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const order = ['section', 'apply_ops', 'validate', 'render'].map((name) => named.indexOf(name));
  assert.ok(order.every((i) => i >= 0), `names each step's tool: ${named.join(', ')}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'in order');
  const tools = new Set(TOOLS.map((t) => t.name));
  for (const name of named) assert.ok(tools.has(name), `edit_section names ${name}, not a tool`);
  assert.match(text, /set-text/);
  assert.match(text, /add-item/);
  assert.match(text, /diff: true/);
});

test('a missing or blank argument is InvalidParams naming it', () => {
  for (const arg of ['doc', 'section', 'request']) {
    for (const value of [undefined, '', '  \n']) {
      const args = { ...ARGS, [arg]: value };
      assert.throws(() => getPrompt('edit_section', args), (e) => e.code === ErrorCode.InvalidParams && e.message.includes(`"${arg}"`), `${arg}: ${JSON.stringify(value)}`);
    }
  }
});
