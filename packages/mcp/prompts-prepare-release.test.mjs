import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { getPrompt, listPrompts } from './prompts.js';
import { TOOLS } from './tools.js';

const named = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const textOf = (args) => {
  const { messages } = getPrompt('prepare_release', args);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, 'user');
  return messages[0].content.text;
};

test('prompts/list holds prepare_release taking a required docs and version', () => {
  const prompt = listPrompts().prompts.find((p) => p.name === 'prepare_release');
  assert.ok(prompt, 'prepare_release is listed');
  assert.deepEqual(prompt.arguments.map(({ name, required }) => ({ name, required })), [{ name: 'docs', required: true }, { name: 'version', required: true }]);
});

test('prepare_release holds the docs and version and names check, apply_ops, accessibility, excerpt and report, in order, each a tool', () => {
  const docs = 'guide/setup.json, guide/usage.json';
  const text = textOf({ docs, version: ' v2.4 ' });
  assert.ok(text.includes(docs), 'the message holds the docs');
  assert.match(text, /ready to publish as v2\.4:/);
  const tools = named(text);
  const order = ['check', 'apply_ops', 'accessibility', 'excerpt', 'report'].map((name) => tools.indexOf(name));
  assert.ok(order.every((i) => i >= 0), `names each step's tool: ${tools.join(', ')}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'in order');
  const real = new Set(TOOLS.map((t) => t.name));
  for (const name of tools) assert.ok(real.has(name), `prepare_release names ${name}, not a tool`);
  for (const words of [/fix: true/, /drafts: true/, /overdue for review/, /do not publish them/, /changelog entry/, /Stop when clean or stuck/, /what remains/]) assert.match(text, words);
});

test('a backtick in the version cannot name a tool', () => {
  const text = textOf({ docs: 'a.json', version: 'v1 `delete`' });
  assert.ok(!named(text).includes('delete'));
});

test('the text stays under 2,000 characters', () => {
  const text = textOf({ docs: 'a.json', version: 'v2.4' });
  assert.ok(text.length < 2000, `${text.length} characters`);
});

test('a missing or blank docs or version is InvalidParams naming it', () => {
  for (const [args, arg] of [[undefined, 'docs'], [{ version: 'v1' }, 'docs'], [{ docs: ' ', version: 'v1' }, 'docs'], [{ docs: 'a.json' }, 'version'], [{ docs: 'a.json', version: '\n' }, 'version']]) {
    assert.throws(() => getPrompt('prepare_release', args), (e) => e.code === ErrorCode.InvalidParams && e.message.includes(`"${arg}"`));
  }
});
