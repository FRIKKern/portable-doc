import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const para = (...content) => ({ type: 'paragraph', content });
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });

const doc = {
  title: 'Setup',
  blocks: [
    { id: 'Github', type: 'heading', level: 2, text: 'Github setup' },
    para(text('Push to Github, see '), text('the repo', [{ type: 'link', href: 'https://example.com/Github' }]), text(' and run '), { type: 'code', value: 'git push Github' }),
  ],
};

const call = async (args) => {
  const reply = await callTool({}, 'replace', args);
  assert.equal(reply.isError, undefined);
  return reply.structuredContent;
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('replace is listed after images, local, read-only and idempotent, and takes doc, old and new', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'images') + 1]?.name, 'replace');
  const tool = TOOLS.find((t) => t.name === 'replace');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'old', 'new']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'old', 'new', 'ignore_case', 'word', 'regex', 'type']);
});

test('Github becomes GitHub in the heading and the paragraph, leaving the id, the link href and the code alone', async () => {
  const sent = structuredClone(doc);
  const got = await call({ doc: sent, old: 'Github', new: 'GitHub' });
  assert.deepEqual(got.changes, [
    { path: '/blocks/0', before: 'Github setup', after: 'GitHub setup' },
    { path: '/blocks/1', before: 'Push to Github, see ', after: 'Push to GitHub, see ' },
  ]);
  assert.equal(got.count, 2);
  assert.equal(got.split, 0);
  const [heading, paragraph] = got.doc.blocks;
  assert.equal(heading.text, 'GitHub setup');
  assert.equal(heading.id, 'Github');
  assert.equal(paragraph.content[0].value, 'Push to GitHub, see ');
  assert.equal(paragraph.content[1].marks[0].href, 'https://example.com/Github');
  assert.deepEqual(paragraph.content[3], { type: 'code', value: 'git push Github' });
  assert.deepEqual(sent, doc, 'the doc sent is not changed');
});

test('ignore_case matches any case; without it other cases are left and nothing changes', async () => {
  const d = { blocks: [para(text('github and GITHUB'))] };
  const loose = await call({ doc: d, old: 'Github', new: 'GitHub', ignore_case: true });
  assert.equal(loose.doc.blocks[0].content[0].value, 'GitHub and GitHub');
  assert.equal(loose.count, 2);
  const strict = await call({ doc: d, old: 'Github', new: 'GitHub' });
  assert.deepEqual(strict, { doc: d, changes: [], count: 0, split: 0 });
});

test('word leaves a longer word that holds old alone', async () => {
  const got = await call({ doc: [para(text('a cat in the catalog'))], old: 'cat', new: 'dog', word: true });
  assert.equal(got.doc[0].content[0].value, 'a dog in the catalog');
  assert.equal(got.count, 1);
});

test('regex puts $1 in, one changes row per match', async () => {
  const got = await call({ doc: { blocks: [para(text('v2.x and v3.x'))] }, old: 'v(\\d+)\\.x', new: 'v$1.0', regex: true });
  assert.equal(got.doc.blocks[0].content[0].value, 'v2.0 and v3.0');
  assert.deepEqual(got.changes, [
    { path: '/blocks/0', before: 'v2.x and v3.x', after: 'v2.0 and v3.x' },
    { path: '/blocks/0', before: 'v2.x and v3.x', after: 'v2.x and v3.0' },
  ]);
});

test('type heading changes only headings', async () => {
  const got = await call({ doc: { blocks: [{ type: 'heading', level: 2, text: 'Github' }, para(text('Github'))] }, old: 'Github', new: 'GitHub', type: 'heading' });
  assert.deepEqual(got.changes, [{ path: '/blocks/0', before: 'Github', after: 'GitHub' }]);
  assert.equal(got.doc.blocks[1].content[0].value, 'Github');
});

test('a match across a bold and a plain leaf is counted in split, not changed', async () => {
  const d = { blocks: [para(text('Git', [{ type: 'bold' }]), text('hub rocks'))] };
  const got = await call({ doc: d, old: 'Github', new: 'GitHub' });
  assert.deepEqual(got, { doc: d, changes: [], count: 0, split: 1 });
});

test('an empty old, word with regex, a bad regex and an unknown type are InvalidParams naming it', async () => {
  const replace = (args) => callTool({}, 'replace', { doc, old: 'Github', new: 'GitHub', ...args });
  await assert.rejects(replace({ old: '' }), invalid(/old cannot be empty/));
  await assert.rejects(replace({ word: true, regex: true }), invalid(/word cannot go with regex/));
  await assert.rejects(replace({ old: '(', regex: true }), invalid(/regex "\(" does not compile/));
  await assert.rejects(replace({ old: 'a*', regex: true }), invalid(/matches empty text/));
  await assert.rejects(replace({ type: 'headng' }), invalid(/"headng" is not a block type; did you mean heading\?/));
  await assert.rejects(replace({ type: 'zzzzzzzz' }), invalid(/not a block type; call blocks for the list/));
  await assert.rejects(replace({ ignore_case: 'yes' }), invalid(/ignore_case must be true or false/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github' }), invalid(/replace needs new/));
});
