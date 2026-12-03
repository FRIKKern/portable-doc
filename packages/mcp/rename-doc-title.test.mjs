// rename_doc with title gives one of the docs sent a new title and rewrites each [[Old title]] wikilink to it. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

const wiki = (target, alias) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, ...(alias ? { alias } : {}), children: [{ type: 'text', value: alias ?? target }] }] });

// Two notes link the checklist by title, one with a heading and words; a third doc links another page.
const docs = [
  { name: 'notes/release.json', doc: { title: 'Release checklist', blocks: [{ type: 'heading', id: 'top', level: 1, content: [{ type: 'text', value: 'Release checklist' }] }, { type: 'heading', id: 'steps', level: 2, content: [{ type: 'text', value: 'Steps' }] }] } },
  { name: 'notes/plan.json', doc: { title: 'Plan', blocks: [wiki('Release checklist')] } },
  { name: 'index.json', doc: { title: 'Index', blocks: [wiki('release checklist#Steps', 'steps'), wiki('Plan')] } },
];
const call = async (args) => (await callTool({}, 'rename_doc', args)).structuredContent;

test('title retitles the doc and its h1 and rewrites both title links, keeping #Steps and the words', async () => {
  const sent = structuredClone(docs);
  const reply = await call({ docs: sent, from: 'notes/release.json', title: 'Launch checklist' });
  assert.deepEqual(sent, docs, 'the docs sent are left as they were');
  assert.deepEqual(reply.docs.map((d) => d.name), ['notes/release.json', 'notes/plan.json', 'index.json']);
  const [release, plan, index] = reply.docs.map((d) => d.doc);
  assert.equal(release.title, 'Launch checklist');
  assert.equal(release.blocks[0].content[0].value, 'Launch checklist');
  assert.equal(release.blocks[1].content[0].value, 'Steps');
  assert.equal(plan.blocks[0].content[0].target, 'Launch checklist');
  assert.equal(index.blocks[0].content[0].target, 'Launch checklist#Steps');
  assert.equal(index.blocks[0].content[0].alias, 'steps');
  assert.equal(index.blocks[1].content[0].target, 'Plan');
  assert.deepEqual(reply.changed, [
    { name: 'notes/release.json', path: '/blocks/0', from: 'Release checklist', to: 'Launch checklist' },
    { name: 'notes/plan.json', path: '/blocks/0', from: '[[Release checklist]]', to: '[[Launch checklist]]' },
    { name: 'index.json', path: '/blocks/0', from: '[[release checklist#Steps]]', to: '[[Launch checklist#Steps]]' },
  ]);
});

test('title beside to renames and retitles the doc at once', async () => {
  const reply = await call({ docs, from: 'notes/release.json', to: 'notes/launch.json', title: 'Launch checklist' });
  assert.equal(reply.docs[0].name, 'notes/launch.json');
  assert.equal(reply.docs[0].doc.title, 'Launch checklist');
  assert.equal(reply.docs[1].doc.blocks[0].content[0].target, 'Launch checklist');
});

test('a title another doc already has, or neither to nor title, is InvalidParams', async () => {
  await assert.rejects(call({ docs, from: 'notes/release.json', title: 'plan' }), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams, e.message);
    assert.match(e.message, /title "plan" is already the title or file name of "notes\/plan\.json"/);
    return true;
  });
  await assert.rejects(call({ docs, from: 'notes/release.json' }), (e) => e.code === ErrorCode.InvalidParams && /give to/.test(e.message));
});
