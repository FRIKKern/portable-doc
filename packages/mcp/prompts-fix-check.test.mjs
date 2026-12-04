import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { getPrompt, listPrompts } from './prompts.js';
import { TOOLS } from './tools.js';

const named = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const textOf = (args) => {
  const { messages } = getPrompt('fix_check', args);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, 'user');
  return messages[0].content.text;
};

test('prompts/list holds fix_check taking a required docs and an optional max_rounds', () => {
  const prompt = listPrompts().prompts.find((p) => p.name === 'fix_check');
  assert.ok(prompt, 'fix_check is listed');
  assert.deepEqual(prompt.arguments.map(({ name, required }) => ({ name, required })), [{ name: 'docs', required: true }, { name: 'max_rounds', required: false }]);
});

test('fix_check holds the docs and names check, explain, apply_ops, then check again, each a tool', () => {
  const docs = JSON.stringify(['a.json']);
  const text = textOf({ docs });
  assert.ok(text.includes(docs), 'the message holds the docs');
  const tools = named(text);
  const order = ['check', 'explain', 'apply_ops'].map((name) => tools.indexOf(name));
  assert.ok(order.every((i) => i >= 0), `names each step's tool: ${tools.join(', ')}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'in order');
  assert.ok(tools.lastIndexOf('check') > tools.indexOf('apply_ops'), 'checks again after the fix');
  const real = new Set(TOOLS.map((t) => t.name));
  for (const name of tools) assert.ok(real.has(name), `fix_check names ${name}, not a tool`);
  for (const words of [/by doc, then by check/, /not seen yet/, /one `apply_ops` call/, /smallest ops/, /Never rewrite a block no problem names/, /fixed nothing/, /why it remains/]) assert.match(text, words);
});

test('max_rounds defaults to 3; a whole number from 1 to 99 sets it, anything else is the default', () => {
  assert.match(textOf({ docs: 'a.json' }), /Stop after 3 rounds/);
  assert.match(textOf({ docs: 'a.json', max_rounds: ' 5 ' }), /Stop after 5 rounds/);
  for (const max_rounds of ['', '0', '-2', '1.5', 'many', '100']) assert.match(textOf({ docs: 'a.json', max_rounds }), /Stop after 3 rounds/, max_rounds);
});

test('the text stays under 2,000 characters', () => {
  const text = textOf({ docs: 'a.json', max_rounds: '99' });
  assert.ok(text.length < 2000, `${text.length} characters`);
});

test('a missing or blank docs is InvalidParams naming it', () => {
  for (const args of [undefined, {}, { max_rounds: '2' }, { docs: '' }, { docs: '  \n' }]) {
    assert.throws(() => getPrompt('fix_check', args), (e) => e.code === ErrorCode.InvalidParams && e.message.includes('"docs"'));
  }
});
