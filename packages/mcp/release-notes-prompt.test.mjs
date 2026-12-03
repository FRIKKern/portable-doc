import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { getPrompt, listPrompts } from './prompts.js';
import { TOOLS } from './tools.js';

const ARGS = { audience: 'people who use the API', since: 'v2.3' };
const named = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const textOf = (args) => {
  const { messages } = getPrompt('release_notes', args);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, 'user');
  return messages[0].content.text;
};

test('prompts/list holds release_notes taking a required audience and an optional since', () => {
  const prompt = listPrompts().prompts.find((p) => p.name === 'release_notes');
  assert.ok(prompt, 'release_notes is listed');
  assert.deepEqual(prompt.arguments.map(({ name, required }) => ({ name, required })), [{ name: 'audience', required: true }, { name: 'since', required: false }]);
});

test('release_notes names diff of two sets with view markdown, then outline, for that audience since that version', () => {
  const text = textOf(ARGS);
  assert.ok(text.includes(ARGS.audience) && text.includes(ARGS.since), 'the message holds the audience and since');
  const tools = named(text);
  const order = ['diff', 'outline'].map((name) => tools.indexOf(name));
  assert.ok(order.every((i) => i >= 0), `names diff and outline: ${tools.join(', ')}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'in order');
  for (const words of [/two lists of \{ name, doc \}/, /view: "markdown"/, /ignore_ids: true/]) assert.match(text, words);
  const real = new Set(TOOLS.map((t) => t.name));
  for (const name of tools) assert.ok(real.has(name), `release_notes names ${name}, not a tool`);
});

test('release_notes groups new, removed or moved, and substantive changes, skips layout and id-only ones, and lists the rest for a person', () => {
  const text = textOf(ARGS);
  const groups = [/new docs/, /removed or moved docs/, /substantive changes to existing docs/].map((re) => text.search(re));
  assert.ok(groups.every((i) => i >= 0), 'names the three groups');
  assert.deepEqual(groups, [...groups].sort((a, b) => a - b), 'in order');
  for (const words of [/Skip what is layout or ids only/, /a change to ids alone/, /its new name/, /#install/, /could not classify/, /for a person/]) assert.match(text, words);
  assert.ok(text.indexOf('Skip') > text.indexOf('`diff`') && text.indexOf('Skip') < text.indexOf('Write short notes'), 'skips before writing');
});

test('since is optional: without it the notes are since the last release', () => {
  const text = textOf({ audience: ARGS.audience });
  assert.match(text, /since the last release/);
  assert.match(textOf({ audience: ARGS.audience, since: '  ' }), /since the last release/);
});

test('a missing or blank audience is InvalidParams naming it', () => {
  for (const args of [undefined, {}, { since: 'v2.3' }, { audience: '' }, { audience: '  \n' }]) {
    assert.throws(() => getPrompt('release_notes', args), (e) => e.code === ErrorCode.InvalidParams && e.message.includes('"audience"'));
  }
});
