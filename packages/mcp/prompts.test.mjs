import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { createServer } from './index.js';
import { PROMPTS, getPrompt } from './prompts.js';
import { TOOLS } from './tools.js';

const ARGS = { write_doc: { topic: 'A packing list' }, draft_from_markdown: { markdown: '# Plan\n\n- [ ] draft\n' }, fix_doc: { doc: '{"blocks":[]}' }, review_doc: { doc: '{"blocks":[]}' }, translate_doc: { doc: '{"blocks":[]}', language: 'Norwegian' }, summarize_doc: { doc: '{"blocks":[]}' }, edit_section: { doc: '{"blocks":[]}', section: '#install', request: 'Add a step for Windows' }, make_accessible: { doc: '{"blocks":[]}' }, reorganise_docs: { goal: 'One folder per topic', docs: 'notes/a.json, notes/b.json' }, release_notes: { audience: 'people who use the API', since: 'v2.3' }, fix_check: { docs: 'a.json' }, prepare_release: { docs: 'a.json', version: 'v2.4' } };
const SAFE_PATH = ['apply_ops', 'explain', 'import_markdown', 'render', 'validate'];
const NAMED = { write_doc: SAFE_PATH, draft_from_markdown: SAFE_PATH, fix_doc: ['apply_ops', 'explain', 'find', 'render', 'upgrade', 'validate'], review_doc: ['apply_ops', 'links', 'lint', 'stats', 'validate'], translate_doc: ['apply_ops', 'ids', 'render', 'section', 'strings', 'validate'], summarize_doc: ['outline', 'section', 'stats'], edit_section: ['apply_ops', 'render', 'section', 'validate'], make_accessible: ['apply_ops', 'get', 'ids', 'images', 'lint', 'stats', 'validate'], reorganise_docs: ['graph', 'links', 'move_section', 'rename_doc', 'split', 'stats'], release_notes: ['diff', 'outline'], fix_check: ['apply_ops', 'check', 'explain'], prepare_release: ['accessibility', 'apply_ops', 'check', 'excerpt', 'report'] };

async function connect() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([createServer({}).connect(serverSide), client.connect(clientSide)]);
  return client;
}

test('lists write_doc, draft_from_markdown, fix_doc, review_doc, translate_doc, summarize_doc, edit_section, make_accessible, reorganise_docs, release_notes, fix_check and prepare_release', async () => {
  const client = await connect();
  try {
    assert.ok(client.getServerCapabilities().prompts);
    const { prompts } = await client.listPrompts();
    assert.deepEqual(prompts.map((p) => p.name), ['write_doc', 'draft_from_markdown', 'fix_doc', 'review_doc', 'translate_doc', 'summarize_doc', 'edit_section', 'make_accessible', 'reorganise_docs', 'release_notes', 'fix_check', 'prepare_release']);
    assert.deepEqual(prompts[0].arguments, [{ name: 'topic', description: 'What the doc is about', required: true }]);
    assert.deepEqual(prompts[1].arguments.map((a) => [a.name, a.required]), [['markdown', true]]);
    const got = await client.getPrompt({ name: 'write_doc', arguments: ARGS.write_doc });
    assert.equal(got.messages.length, 1);
    assert.equal(got.messages[0].role, 'user');
    assert.match(got.messages[0].content.text, /A packing list/);
    const draft = await client.getPrompt({ name: 'draft_from_markdown', arguments: ARGS.draft_from_markdown });
    assert.match(draft.messages[0].content.text, /- \[ \] draft/);
  } finally {
    await client.close();
  }
});

test('every tool named in a prompt is in TOOLS', () => {
  const tools = new Set(TOOLS.map((t) => t.name));
  for (const prompt of PROMPTS) {
    const text = getPrompt(prompt.name, ARGS[prompt.name]).messages.map((m) => m.content.text).join('\n');
    const named = [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    // No skip-pass: the safe path names each step's tool.
    assert.deepEqual([...new Set(named)].sort(), NAMED[prompt.name], prompt.name);
    for (const name of named) assert.ok(tools.has(name), `${prompt.name} names ${name}, not a tool`);
  }
});

test('a missing argument or an unknown prompt is InvalidParams naming it', async () => {
  for (const [name, arg] of [['write_doc', 'topic'], ['draft_from_markdown', 'markdown']]) {
    for (const args of [undefined, {}, { [arg]: '  ' }]) {
      assert.throws(() => getPrompt(name, args), (e) => e.code === ErrorCode.InvalidParams && e.message.includes(`"${arg}"`));
    }
  }
  assert.throws(() => getPrompt('nope', {}), (e) => e.code === ErrorCode.InvalidParams && /no prompt "nope"/.test(e.message));
  const client = await connect();
  try {
    await assert.rejects(client.getPrompt({ name: 'write_doc', arguments: {} }), (e) => e.code === ErrorCode.InvalidParams && /"topic"/.test(e.message));
  } finally {
    await client.close();
  }
});

test('make_accessible takes doc and an optional lang, and walks lint fix, images, stats readability and apply_ops', async () => {
  const client = await connect();
  try {
    const { prompts } = await client.listPrompts();
    const access = prompts.find((p) => p.name === 'make_accessible');
    assert.ok(access, 'make_accessible is listed');
    assert.deepEqual(access.arguments.map(({ name, required }) => [name, required]), [['doc', true], ['lang', false]]);
    const doc = '{"blocks":[{"id":"i","type":"image","src":"a.png"}]}';
    const got = await client.getPrompt({ name: 'make_accessible', arguments: { doc, lang: 'Norwegian' } });
    assert.equal(got.messages.length, 1);
    const text = got.messages[0].content.text;
    assert.ok(text.includes(doc), 'the message holds the doc');
    const named = [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const order = ['lint', 'images', 'apply_ops', 'stats', 'validate'].map((name) => named.indexOf(name));
    assert.ok(order.every((i) => i >= 0), `names each step's tool: ${named.join(', ')}`);
    assert.deepEqual(order, [...order].sort((a, b) => a - b), 'in order');
    for (const words of [/fix: true/, /readability: true/, /over 35/, /"patch-block"/, /alt ""/, /"add-header"/, /needs a person/, /in Norwegian/]) assert.match(text, words);
    assert.match(getPrompt('make_accessible', { doc }).messages[0].content.text, /meta\.lang/);
    await assert.rejects(client.getPrompt({ name: 'make_accessible', arguments: { lang: 'Norwegian' } }), (e) => e.code === ErrorCode.InvalidParams && /"doc"/.test(e.message));
  } finally {
    await client.close();
  }
});
