import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { createServer } from './index.js';
import { PROMPTS, getPrompt } from './prompts.js';
import { TOOLS } from './tools.js';

const ARGS = { write_doc: { topic: 'A packing list' }, draft_from_markdown: { markdown: '# Plan\n\n- [ ] draft\n' }, fix_doc: { doc: '{"blocks":[]}' }, review_doc: { doc: '{"blocks":[]}' }, translate_doc: { doc: '{"blocks":[]}', language: 'Norwegian' }, summarize_doc: { doc: '{"blocks":[]}' }, edit_section: { doc: '{"blocks":[]}', section: '#install', request: 'Add a step for Windows' } };
const SAFE_PATH = ['apply_ops', 'explain', 'import_markdown', 'render', 'validate'];
const NAMED = { write_doc: SAFE_PATH, draft_from_markdown: SAFE_PATH, fix_doc: ['apply_ops', 'explain', 'find', 'render', 'upgrade', 'validate'], review_doc: ['apply_ops', 'links', 'lint', 'stats', 'validate'], translate_doc: ['apply_ops', 'ids', 'render', 'section', 'validate'], summarize_doc: ['outline', 'section', 'stats'], edit_section: ['apply_ops', 'render', 'section', 'validate'] };

async function connect() {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([createServer({}).connect(serverSide), client.connect(clientSide)]);
  return client;
}

test('lists write_doc, draft_from_markdown, fix_doc, review_doc, translate_doc, summarize_doc and edit_section', async () => {
  const client = await connect();
  try {
    assert.ok(client.getServerCapabilities().prompts);
    const { prompts } = await client.listPrompts();
    assert.deepEqual(prompts.map((p) => p.name), ['write_doc', 'draft_from_markdown', 'fix_doc', 'review_doc', 'translate_doc', 'summarize_doc', 'edit_section']);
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
