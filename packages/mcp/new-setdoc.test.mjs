// The new tool gives the doc portable-doc new writes; set_doc sets a doc's title and meta as set --doc does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const call = async (name, args) => {
  const reply = await callTool({}, name, args);
  assert.ok(!reply.isError, reply.content[0].text);
  return reply.structuredContent;
};

const text = (value) => [{ type: 'text', value }];
const doc = { title: 'Guide', meta: { lang: 'en', summary: 'How to start' }, blocks: [{ id: 'intro', type: 'paragraph', content: text('Hello') }] };

test('new and set_doc are listed after strings, each read-only', () => {
  const at = TOOLS.findIndex((t) => t.name === 'strings');
  assert.deepEqual(TOOLS.slice(at + 1, at + 3).map((t) => t.name), ['new', 'set_doc']);
  for (const name of ['new', 'set_doc']) assert.equal(TOOLS.find((t) => t.name === name).annotations.readOnlyHint, true);
});

test('new with template changelog and title Release 2 equals portable-doc new --template changelog --title "Release 2"', async () => {
  const r = await cli(['new', '--template', 'changelog', '--title', 'Release 2']);
  assert.equal(r.status, 0, r.stderr);
  const { doc: made } = await call('new', { template: 'changelog', title: 'Release 2' });
  assert.deepEqual(made, JSON.parse(r.stdout));
  assert.equal(validate(made).ok, true);
});

test('new gives each named starter as portable-doc new writes it, the plain one by default', async () => {
  for (const template of ['guide', 'meeting']) {
    const r = await cli(['new', '--template', template, '--title', 'Weekly']);
    assert.deepEqual((await call('new', { template, title: 'Weekly' })).doc, JSON.parse(r.stdout), template);
  }
  const plain = await cli(['new']);
  assert.deepEqual((await call('new', {})).doc, JSON.parse(plain.stdout));
  assert.deepEqual((await call('new', { template: 'starter', title: 'Untitled' })).doc, JSON.parse(plain.stdout));
});

test('new fills {{title}} and {{date}} in a template doc, the date fixed', async () => {
  const template = { title: '{{title}}', blocks: [{ type: 'paragraph', content: text('Held on {{date}}: {{title}}') }] };
  const { doc: made } = await call('new', { template, title: 'Weekly', date: '2026-05-01' });
  assert.deepEqual(made, { title: 'Weekly', blocks: [{ type: 'paragraph', content: text('Held on 2026-05-01: Weekly') }] });
  const broken = await callTool({}, 'new', { template: { blocks: [{ type: 'heading', level: 9, content: text('{{title}}') }] } });
  assert.equal(broken.isError, true);
  assert.ok(broken.structuredContent.errors.length > 0);
});

test('new refuses an unknown template naming the closest, a bad date and a date for a named starter', async () => {
  await assert.rejects(callTool({}, 'new', { template: 'changlog' }), invalid(/Did you mean changelog\?/));
  await assert.rejects(callTool({}, 'new', { template: 'zzzzzzzzz' }), invalid(/templates: starter, guide, changelog, meeting/));
  await assert.rejects(callTool({}, 'new', { template: { blocks: [] }, date: 'May 1' }), invalid(/date must be YYYY-MM-DD/));
  await assert.rejects(callTool({}, 'new', { template: 'meeting', date: '2026-05-01' }), invalid(/date applies only to a template doc/));
  await assert.rejects(callTool({}, 'new', { title: 5 }), invalid(/title must be a string/));
});

test('set_doc with meta.lang nb and a title changes both and lists them, blocks and the sent doc untouched', async () => {
  const sent = structuredClone(doc);
  const reply = await call('set_doc', { doc: sent, set: { title: 'Install guide', 'meta.lang': 'nb' } });
  assert.equal(reply.doc.title, 'Install guide');
  assert.deepEqual(reply.doc.meta, { lang: 'nb', summary: 'How to start' });
  assert.deepEqual(reply.doc.blocks, doc.blocks);
  assert.deepEqual(reply.changed, ['title', 'meta.lang']);
  assert.deepEqual(sent, doc);
});

test('set_doc lists only the keys whose value differs, and makes meta when it is missing', async () => {
  assert.deepEqual((await call('set_doc', { doc, set: { title: 'Guide', 'meta.lang': 'nb' } })).changed, ['meta.lang']);
  const reply = await call('set_doc', { doc: { blocks: doc.blocks }, set: { 'meta.tags': ['a'] } });
  assert.deepEqual(reply.doc.meta, { tags: ['a'] });
});

test('set_doc unset meta.summary removes it, as set --doc meta.summary= does', async () => {
  const reply = await call('set_doc', { doc, unset: ['meta.summary'] });
  assert.equal(Object.hasOwn(reply.doc.meta, 'summary'), false);
  assert.deepEqual(reply.changed, ['meta.summary']);
  assert.deepEqual((await call('set_doc', { doc: reply.doc, unset: ['meta.summary'] })).changed, []);
});

test('set_doc refuses a title of 5, blocks, another dotted key, a bare blocks array and an empty change', async () => {
  await assert.rejects(callTool({}, 'set_doc', { doc, set: { title: 5 } }), invalid(/title must be a string/));
  await assert.rejects(callTool({}, 'set_doc', { doc, set: { blocks: [] } }), invalid(/cannot set blocks/));
  await assert.rejects(callTool({}, 'set_doc', { doc, set: { 'blocks.0': 1 } }), invalid(/is not a doc key/));
  await assert.rejects(callTool({}, 'set_doc', { doc: { blocks: [], meta: 'x' }, set: { 'meta.lang': 'nb' } }), invalid(/not an object/));
  await assert.rejects(callTool({}, 'set_doc', { doc: doc.blocks, set: { title: 'X' } }), invalid(/a bare blocks array has no title or meta/));
  await assert.rejects(callTool({}, 'set_doc', { doc, set: { title: 'X' }, unset: ['title'] }), invalid(/both set and unset/));
  await assert.rejects(callTool({}, 'set_doc', { doc }), invalid(/at least one key/));
});
