import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

async function cli(args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(args, io), 0);
  return JSON.parse(stdout);
}

const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('new and set_doc are listed, local and read-only', () => {
  for (const name of ['new', 'set_doc']) {
    const tool = TOOLS.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  }
});

test('new with template changelog and title Release 2 is what portable-doc new writes', async () => {
  const reply = await callTool({}, 'new', { template: 'changelog', title: 'Release 2', date: '2026-01-15' });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent.doc, await cli(['new', '--template', 'changelog', '--title', 'Release 2']));
  assert.equal(validate(reply.structuredContent.doc).ok, true);
});

test('new with no template is the plain starter, and every template validates', async () => {
  assert.deepEqual((await callTool({}, 'new', { title: 'Notes' })).structuredContent.doc, await cli(['new', '--title', 'Notes']));
  for (const template of ['guide', 'changelog', 'meeting', 'starter']) assert.equal(validate((await callTool({}, 'new', { template })).structuredContent.doc).ok, true, template);
});

test('new fills the meeting date, and refuses an unknown template naming the closest', async () => {
  const { doc } = (await callTool({}, 'new', { template: 'meeting', title: 'Weekly', date: '2026-01-15' })).structuredContent;
  assert.equal(doc.blocks[1].content[0].value, 'Date: 2026-01-15');
  await assert.rejects(callTool({}, 'new', { template: 'meetng' }), invalid(/unknown template "meetng".*Did you mean meeting\?/));
  await assert.rejects(callTool({}, 'new', { date: '15.01.2026' }), invalid(/date must be YYYY-MM-DD/));
});

const doc = { title: 'Guide', meta: { lang: 'en', summary: 'How to start' }, blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'The tide turns at noon.' }] }] };

test('set_doc with meta.lang nb and title changes both and lists them', async () => {
  const reply = await callTool({}, 'set_doc', { doc, set: { 'meta.lang': 'nb', title: 'Install guide' } });
  assert.equal(reply.isError, undefined);
  const { doc: out, changed } = reply.structuredContent;
  assert.equal(out.title, 'Install guide');
  assert.equal(out.meta.lang, 'nb');
  assert.deepEqual(out.blocks, doc.blocks);
  assert.deepEqual(changed, ['meta.lang', 'title']);
  assert.equal(doc.meta.lang, 'en');
});

test('set_doc unset meta.summary removes it; a value set as it was is not listed', async () => {
  const { doc: out, changed } = (await callTool({}, 'set_doc', { doc, set: { title: 'Guide' }, unset: ['meta.summary'] })).structuredContent;
  assert.equal(Object.hasOwn(out.meta, 'summary'), false);
  assert.deepEqual(changed, ['meta.summary']);
});

test('set_doc refuses a title of 5, blocks, other dotted keys and a bare blocks array', async () => {
  await assert.rejects(callTool({}, 'set_doc', { doc, set: { title: 5 } }), invalid(/title must be a string/));
  await assert.rejects(callTool({}, 'set_doc', { doc, set: { blocks: [] } }), invalid(/cannot set blocks/));
  await assert.rejects(callTool({}, 'set_doc', { doc, set: { 'x.y': 1 } }), invalid(/is not a doc key/));
  await assert.rejects(callTool({}, 'set_doc', { doc: doc.blocks, set: { title: 'X' } }), invalid(/bare blocks array/));
  await assert.rejects(callTool({}, 'set_doc', { doc }), invalid(/at least one key/));
});
