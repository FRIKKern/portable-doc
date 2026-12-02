import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  blocks: [
    { type: 'heading', level: 2, text: 'Github setup' },
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Push to Github first.' },
        { type: 'link', href: 'https://example.com/Github', children: [{ type: 'text', value: 'the repo' }] },
        { type: 'code', value: 'git push Github' },
      ],
    },
  ],
};

const replace = async (args) => (await callTool({}, 'replace', args)).structuredContent;

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('replace is listed after images, local, read-only and idempotent, and needs doc, old and new', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'images') + 1]?.name, 'replace');
  const tool = TOOLS.find((t) => t.name === 'replace');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'old', 'new']);
});

test('Github becomes GitHub in the heading and the paragraph, with two changes, the href and the code span untouched', async () => {
  const sent = structuredClone(doc);
  const reply = await callTool({}, 'replace', { doc, old: 'Github', new: 'GitHub' });
  assert.equal(reply.isError, undefined);
  const out = reply.structuredContent;
  assert.deepEqual(out.changes, [
    { path: '/blocks/0', before: 'Github setup', after: 'GitHub setup' },
    { path: '/blocks/1', before: 'Push to Github first.', after: 'Push to GitHub first.' },
  ]);
  assert.equal(out.count, 2);
  assert.equal(out.split, 0);
  assert.equal(out.doc.blocks[0].text, 'GitHub setup');
  assert.equal(out.doc.blocks[1].content[0].value, 'Push to GitHub first.');
  assert.equal(out.doc.blocks[1].content[1].href, 'https://example.com/Github');
  assert.equal(out.doc.blocks[1].content[2].value, 'git push Github');
  assert.deepEqual(doc, sent, 'the doc sent is not changed');
});

test('ignore_case matches any case; without it a lower-case old finds nothing', async () => {
  assert.equal((await replace({ doc, old: 'github', new: 'GitHub', ignore_case: true })).count, 2);
  const none = await replace({ doc, old: 'github', new: 'GitHub' });
  assert.deepEqual([none.count, none.changes], [0, []]);
  assert.deepEqual(none.doc, doc);
});

test('word leaves a longer word alone', async () => {
  const out = await replace({ doc: { blocks: [{ type: 'paragraph', text: 'Github and Githubber' }] }, old: 'Github', new: 'GitHub', word: true });
  assert.equal(out.count, 1);
  assert.equal(out.doc.blocks[0].text, 'GitHub and Githubber');
});

test('regex fills $1 into new, and each row shows its own match', async () => {
  const out = await replace({ doc: [{ type: 'paragraph', text: 'Use v2.x or v3.x' }], old: 'v(\\d+)\\.x', new: 'v$1.0', regex: true });
  assert.equal(out.doc[0].text, 'Use v2.0 or v3.0');
  assert.deepEqual(out.changes, [
    { path: '/blocks/0', before: 'Use v2.x or v3.x', after: 'Use v2.0 or v3.x' },
    { path: '/blocks/0', before: 'Use v2.x or v3.x', after: 'Use v2.x or v3.0' },
  ]);
});

test('type heading, or its alias h2, changes only the heading', async () => {
  for (const type of ['heading', 'h2']) {
    const out = await replace({ doc, old: 'Github', new: 'GitHub', type });
    assert.deepEqual(out.changes.map((c) => c.path), ['/blocks/0'], type);
    assert.equal(out.doc.blocks[1].content[0].value, 'Push to Github first.', type);
  }
});

test('a match split across bold and plain is counted in split, not changed', async () => {
  const split = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Git' }, { type: 'text', value: 'hub', marks: [{ type: 'bold' }] }] }] };
  const out = await replace({ doc: split, old: 'Github', new: 'GitHub' });
  assert.deepEqual([out.count, out.split, out.doc], [0, 1, split]);
});

test('a rewritten doc the validator refuses is a tool error with its errors', async () => {
  const reply = await callTool({}, 'replace', { doc: { blocks: [{ type: 'paragraf', text: 'Github' }] }, old: 'Github', new: 'GitHub' });
  assert.equal(reply.isError, true);
  assert.match(reply.structuredContent.error, /does not validate/);
  assert.equal(reply.structuredContent.errors[0].code, 'unknown_block_type');
});

test('an empty old, word with regex, a bad or empty-matching regex and an unknown type are InvalidParams naming it', async () => {
  const call = (args) => callTool({}, 'replace', { doc, old: 'Github', new: 'GitHub', ...args });
  await assert.rejects(call({ old: '' }), invalid(/old cannot be empty/));
  await assert.rejects(call({ word: true, regex: true }), invalid(/word cannot go with regex/));
  await assert.rejects(call({ old: '(', regex: true }), invalid(/old is not a regular expression/));
  await assert.rejects(call({ old: 'x*', regex: true }), invalid(/matches empty text/));
  await assert.rejects(call({ type: 'headng' }), invalid(/unknown block type "headng"; Did you mean heading\?/));
  await assert.rejects(call({ type: 'qqqqqqqqqqqq' }), invalid(/unknown block type "qqqqqqqqqqqq"; call blocks with no argument for the list/));
  await assert.rejects(call({ ignore_case: 'yes' }), invalid(/ignore_case must be true or false/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github' }), invalid(/replace needs new/));
  await assert.rejects(call({ doc: 'x' }), invalid(/doc must be an object with a blocks array/));
});
