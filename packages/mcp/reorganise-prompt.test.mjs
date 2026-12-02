import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { REORGANISE_STEPS, getPrompt, listPrompts } from './prompts.js';
import { TOOLS } from './tools.js';

const ARGS = { goal: 'One folder per topic, no orphans', docs: 'notes/a.json, notes/b.json, notes/c.json' };
const named = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const OPTIONAL = ['move_section', 'rename_doc', 'split'];

test('prompts/list holds reorganise_docs taking a required goal and docs', () => {
  const prompt = listPrompts().prompts.find((p) => p.name === 'reorganise_docs');
  assert.ok(prompt, 'reorganise_docs is listed');
  assert.deepEqual(prompt.arguments.map(({ name, required }) => ({ name, required })), [{ name: 'goal', required: true }, { name: 'docs', required: true }]);
});

test('reorganise_docs holds goal and docs and walks graph, stats, a proposal, the moves, links fix and a report, in order', () => {
  const { messages } = getPrompt('reorganise_docs', ARGS);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, 'user');
  const text = messages[0].content.text;
  assert.ok(text.includes(ARGS.goal) && text.includes(ARGS.docs), 'the message holds the goal and the docs');
  const tools = named(text);
  const order = ['graph', 'stats', 'links'].map((name) => tools.indexOf(name));
  assert.ok(order.every((i) => i >= 0), `names graph, stats and links: ${tools.join(', ')}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'in order');
  assert.ok(text.indexOf('Propose') > text.indexOf('`stats`'), 'proposes after mapping');
  assert.ok(text.indexOf('Propose') < text.indexOf('`links`'), 'proposes before fixing links');
  for (const words of [/sections: true/, /check: true and fix: true/, /new name/, /could not fix/]) assert.match(text, words);
  const real = new Set(TOOLS.map((t) => t.name));
  for (const name of tools) assert.ok(real.has(name), `reorganise_docs names ${name}, not a tool`);
});

test('move_section, rename_doc and split are named exactly when their tool file exists', () => {
  const text = getPrompt('reorganise_docs', ARGS).messages[0].content.text;
  const tools = named(text);
  for (const name of OPTIONAL) {
    const exists = fs.existsSync(new URL(`./tools/${name}.js`, import.meta.url));
    assert.equal(tools.includes(name), exists, `${name}: file ${exists ? 'exists' : 'missing'}`);
  }
  // Each one alone, and none: the text names only the tools that are there.
  for (const only of [...OPTIONAL.map((n) => [n]), []]) {
    const steps = REORGANISE_STEPS((name) => only.includes(name)).join('\n');
    for (const name of OPTIONAL) assert.equal(named(steps).includes(name), only.includes(name), `${name} with only [${only}]`);
    for (const name of ['graph', 'stats', 'links']) assert.ok(named(steps).includes(name), `${name} with only [${only}]`);
  }
  assert.match(REORGANISE_STEPS(() => false).join('\n'), /by hand/);
});

test('a missing or blank goal or docs is InvalidParams naming it', () => {
  for (const args of [{}, { docs: ARGS.docs }, { goal: '', docs: ARGS.docs }, { goal: '  \n', docs: ARGS.docs }]) {
    assert.throws(() => getPrompt('reorganise_docs', args), (e) => e.code === ErrorCode.InvalidParams && e.message.includes('"goal"'));
  }
  assert.throws(() => getPrompt('reorganise_docs', { goal: ARGS.goal }), (e) => e.code === ErrorCode.InvalidParams && e.message.includes('"docs"'));
});
