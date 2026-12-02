// The new tool gives the doc portable-doc new writes; set_doc sets a doc's title and meta as set --doc does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const DATE = '2026-01-02';
const call = async (name, args) => (await callTool({}, name, args)).structuredContent;

test('new and set_doc follow graph in the tool list', () => {
  const at = TOOLS.findIndex((t) => t.name === 'graph');
  assert.deepEqual(TOOLS.slice(at + 1, at + 3).map((t) => t.name), ['new', 'set_doc']);
});

test('new with template changelog gives the doc portable-doc new --template changelog writes', async () => {
  const out = await cli(['new', '--template', 'changelog', '--title', 'Release 2']);
  assert.equal(out.status, 0, out.stderr);
  const { doc } = await call('new', { template: 'changelog', title: 'Release 2', date: DATE });
  assert.deepEqual(doc, JSON.parse(out.stdout));
  assert.equal(doc.title, 'Release 2');
  assert.deepEqual(validate(doc), { ok: true });
});

test('every starter equals portable-doc new for it, and the plain one is the default', async () => {
  for (const template of ['guide', 'meeting']) {
    const out = await cli(['new', '--template', template, '--title', 'Notes']);
    assert.deepEqual((await call('new', { template, title: 'Notes' })).doc, JSON.parse(out.stdout), template);
  }
  const plain = await cli(['new']);
  assert.deepEqual((await call('new', {})).doc, JSON.parse(plain.stdout));
  assert.deepEqual((await call('new', { template: 'starter', title: 'Untitled' })).doc, JSON.parse(plain.stdout));
});

test('date fills the meeting Date line and nothing else', async () => {
  const { doc } = await call('new', { template: 'meeting', title: 'Weekly', date: DATE });
  assert.deepEqual(doc.blocks[1].content, [{ type: 'text', value: `Date: ${DATE}` }]);
  const plain = (await call('new', { template: 'meeting', title: 'Weekly' })).doc;
  assert.deepEqual(doc.blocks.slice(2), plain.blocks.slice(2));
  assert.deepEqual(validate(doc), { ok: true });
  await assert.rejects(callTool({}, 'new', { template: 'meeting', date: '2 Jan' }), invalid(/date must be a date as YYYY-MM-DD/));
});

test('an unknown template is InvalidParams naming the closest', async () => {
  await assert.rejects(callTool({}, 'new', { template: 'changlog' }), invalid(/unknown template "changlog".*Did you mean changelog\?/));
  await assert.rejects(callTool({}, 'new', { title: 5 }), invalid(/title must be a string/));
});

const doc = { title: 'Guide', meta: { summary: 'Old words', lang: 'en' }, blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Hi' }] }] };

test('set_doc sets meta.lang and the title, lists both and leaves the doc sent alone', async () => {
  const sent = structuredClone(doc);
  const reply = await call('set_doc', { doc: sent, set: { title: 'Install guide', 'meta.lang': 'nb' } });
  assert.deepEqual(reply.changed, ['title', 'meta.lang']);
  assert.equal(reply.doc.title, 'Install guide');
  assert.deepEqual(reply.doc.meta, { summary: 'Old words', lang: 'nb' });
  assert.deepEqual(reply.doc.blocks, doc.blocks);
  assert.deepEqual(sent, doc);
});

test('set_doc unset removes meta.summary; a key set to its own value is not listed as changed', async () => {
  const reply = await call('set_doc', { doc, set: { 'meta.lang': 'en' }, unset: ['meta.summary', 'meta.missing'] });
  assert.deepEqual(reply.changed, ['meta.summary']);
  assert.deepEqual(reply.doc.meta, { lang: 'en' });
});

test('set_doc makes meta when it is missing, as set --doc does', async () => {
  const out = await call('set_doc', { doc: { blocks: [] }, set: { 'meta.lang': 'nb' } });
  assert.deepEqual(out, { doc: { blocks: [], meta: { lang: 'nb' } }, changed: ['meta.lang'] });
});

test('set_doc refuses what set --doc refuses, and a title that is not a string', async () => {
  await assert.rejects(callTool({}, 'set_doc', { doc, set: { title: 5 } }), invalid(/title must be a string, got 5/));
  await assert.rejects(callTool({}, 'set_doc', { doc, set: { blocks: [] } }), invalid(/cannot set blocks/));
  await assert.rejects(callTool({}, 'set_doc', { doc, set: { 'lang.x': 'nb' } }), invalid(/lang\.x is not a doc key/));
  await assert.rejects(callTool({}, 'set_doc', { doc: { meta: 'x', blocks: [] }, set: { 'meta.lang': 'nb' } }), invalid(/not an object/));
  await assert.rejects(callTool({}, 'set_doc', { doc: [], set: { title: 'T' } }), invalid(/bare blocks array has no title or meta/));
  await assert.rejects(callTool({}, 'set_doc', { doc, set: { title: 'T' }, unset: ['title'] }), invalid(/"title" is both set and unset/));
  await assert.rejects(callTool({}, 'set_doc', { doc }), invalid(/at least one key/));
  await assert.rejects(callTool({}, 'set_doc', { doc, set: [] }), invalid(/set must be an object/));
});

test('set_doc on a doc that would not validate is a tool error with the errors', async () => {
  const broken = { blocks: [{ type: 'nope' }] };
  const reply = await callTool({}, 'set_doc', { doc: broken, set: { title: 'T' } });
  assert.equal(reply.isError, true);
  assert.equal(reply.structuredContent.error, 'not changed, the doc would not validate');
  assert.ok(reply.structuredContent.errors.length > 0);
});
