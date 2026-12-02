import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });

const doc = {
  blocks: [
    { id: 'Github', type: 'heading', level: 2, content: [text('Github notes')] },
    para(text('We host on Github. '), text('the repo', [{ type: 'link', href: 'https://example.com/Github' }]), text(' and run '), { type: 'code', value: 'Github' }),
  ],
};

const call = async (args) => {
  const reply = await callTool({}, 'replace', args);
  assert.equal(reply.isError, undefined);
  return reply.structuredContent;
};
const refused = (args, pattern) => assert.rejects(callTool({}, 'replace', args), (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message));

test('replace is listed, local, and takes doc, old, new, ignore_case, word, regex and type', () => {
  const tool = TOOLS.find((t) => t.name === 'replace');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'old', 'new']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'old', 'new', 'ignore_case', 'word', 'regex', 'type']);
});

test('Github becomes GitHub in the heading and the paragraph, the id, link address and code left alone, the doc sent unchanged', async () => {
  const sent = structuredClone(doc);
  const got = await call({ doc, old: 'Github', new: 'GitHub' });
  assert.deepEqual(doc, sent);
  assert.deepEqual(got.changes, [
    { path: '/blocks/0', before: 'Github notes', after: 'GitHub notes' },
    { path: '/blocks/1', before: 'We host on Github. ', after: 'We host on GitHub. ' },
  ]);
  assert.equal(got.count, 2);
  assert.equal(got.split, 0);
  const [heading, paragraph] = got.doc.blocks;
  assert.equal(heading.id, 'Github');
  assert.equal(heading.content[0].value, 'GitHub notes');
  assert.equal(paragraph.content[0].value, 'We host on GitHub. ');
  assert.equal(paragraph.content[1].marks[0].href, 'https://example.com/Github');
  assert.deepEqual(paragraph.content[3], { type: 'code', value: 'Github' });
});

test('ignore_case matches whatever the case; without it nothing is found and the doc comes back as sent', async () => {
  assert.equal((await call({ doc, old: 'github', new: 'GitHub', ignore_case: true })).count, 2);
  const none = await call({ doc, old: 'github', new: 'GitHub' });
  assert.deepEqual(none, { doc, changes: [], count: 0, split: 0 });
});

test('word matches only whole words, regex fills in $1, and type keeps to one block type or its alias', async () => {
  const cats = { blocks: [para(text('cat catalog concat cat'))] };
  const word = await call({ doc: cats, old: 'cat', new: 'dog', word: true });
  assert.equal(word.doc.blocks[0].content[0].value, 'dog catalog concat dog');
  assert.equal(word.count, 2);
  const versions = { blocks: [para(text('Use v2.x or v3.x'))] };
  const regex = await call({ doc: versions, old: 'v(\\d+)\\.x', new: 'v$1.0', regex: true });
  assert.equal(regex.doc.blocks[0].content[0].value, 'Use v2.0 or v3.0');
  assert.deepEqual(regex.changes.map((c) => c.after), ['Use v2.0 or v3.x', 'Use v2.x or v3.0']);
  for (const type of ['heading', 'h2']) {
    const only = await call({ doc, old: 'Github', new: 'GitHub', type });
    assert.deepEqual(only.changes.map((c) => c.path), ['/blocks/0'], type);
    assert.equal(only.doc.blocks[1].content[0].value, 'We host on Github. ');
  }
});

test('a match across neighbouring text leaves is counted in split, not changed', async () => {
  const apart = { blocks: [para(text('Git'), text('hub', ['bold']))] };
  assert.deepEqual(await call({ doc: apart, old: 'Github', new: 'GitHub' }), { doc: apart, changes: [], count: 0, split: 1 });
});

test('a bad regex, an empty old, word with regex, an unknown type and a doc that would not validate are InvalidParams', async () => {
  await refused({ doc, old: '(', new: 'x', regex: true }, /regex: /);
  await refused({ doc, old: 'a*', new: 'x', regex: true }, /matches empty text/);
  await refused({ doc, old: '', new: 'x' }, /old must be the words to replace/);
  await refused({ doc, old: 'Github', new: 'GitHub', word: true, regex: true }, /word cannot go with regex/);
  await refused({ doc, old: 'Github', new: 'GitHub', type: 'headng' }, /unknown block type "headng"; Did you mean "heading"\?/);
  await refused({ doc, old: 'Github', new: 'GitHub', ignore_case: 'yes' }, /ignore_case must be true or false/);
  await refused({ doc: { title: 'x' }, old: 'Github', new: 'GitHub' }, /doc must be/);
  const broken = { blocks: [{ type: 'note', kind: 'fancy', text: 'Github' }] };
  await refused({ doc: broken, old: 'Github', new: 'GitHub' }, /not replaced, the doc would not validate: value_not_allowed at \/blocks\/0\/kind/);
});
