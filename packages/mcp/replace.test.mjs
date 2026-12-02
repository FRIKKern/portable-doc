import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const para = (value, id) => ({ ...(id ? { id } : {}), type: 'paragraph', content: [{ type: 'text', value }] });

const doc = {
  blocks: [
    { id: 'github', type: 'heading', level: 2, content: [{ type: 'text', value: 'Github notes' }] },
    {
      id: 'host',
      type: 'paragraph',
      content: [
        { type: 'text', value: 'We host on Github, see ' },
        { type: 'text', value: 'our repo', marks: [{ type: 'link', href: 'https://github.com/Github' }] },
        { type: 'text', value: ' and ' },
        { type: 'code', value: 'Github' },
      ],
    },
  ],
};
const sent = structuredClone(doc);

const replace = async (args) => {
  const reply = await callTool({}, 'replace', args);
  assert.equal(reply.isError, undefined, reply.content[0].text);
  return reply.structuredContent;
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

async function cliJson(args, input) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => input, stdinIsTTY: false };
  await main(['replace', ...args, '--json'], io);
  return JSON.parse(stdout);
}

test('replace is listed, local, and takes doc, old, new, ignore_case, word, regex and type', () => {
  const tool = TOOLS.find((t) => t.name === 'replace');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'old', 'new']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'old', 'new', 'ignore_case', 'word', 'regex', 'type']);
});

test('Github becomes GitHub in the heading and paragraph only; ids, the link address and the code stay', async () => {
  const got = await replace({ doc, old: 'Github', new: 'GitHub' });
  assert.deepEqual(got.changes, [
    { path: '/blocks/0', before: 'Github notes', after: 'GitHub notes' },
    { path: '/blocks/1', before: 'We host on Github, see ', after: 'We host on GitHub, see ' },
  ]);
  assert.equal(got.count, 2);
  assert.equal(got.split, 0);
  const want = structuredClone(doc);
  want.blocks[0].content[0].value = 'GitHub notes';
  want.blocks[1].content[0].value = 'We host on GitHub, see ';
  assert.deepEqual(got.doc, want);
  assert.deepEqual(doc, sent, 'the doc sent is not changed');
  // The rows portable-doc replace --json prints, without their file.
  assert.deepEqual((await cliJson(['Github', 'GitHub'], JSON.stringify(doc))).map(({ file, ...row }) => row), got.changes);
});

test('ignore_case, word, regex with $1, a literal $ without regex, and type', async () => {
  assert.equal((await replace({ doc, old: 'GITHUB', new: 'GitHub' })).count, 0);
  assert.deepEqual((await replace({ doc, old: 'GITHUB', new: 'GitHub' })).doc, doc);
  assert.equal((await replace({ doc, old: 'GITHUB', new: 'GitHub', ignore_case: true })).count, 2);

  const words = { blocks: [para('Github and Githubber')] };
  assert.equal((await replace({ doc: words, old: 'Github', new: 'GitHub' })).count, 2);
  const whole = await replace({ doc: words, old: 'Github', new: 'GitHub', word: true });
  assert.equal(whole.count, 1);
  assert.equal(whole.doc.blocks[0].content[0].value, 'GitHub and Githubber');

  const versions = await replace({ doc: [para('see v2.x and v3.x', 'v2-x')], old: 'v(\\d+)\\.x', new: 'v$1.0', regex: true });
  assert.deepEqual(versions.changes, [
    { path: '/blocks/0', before: 'see v2.x and v3.x', after: 'see v2.0 and v3.x' },
    { path: '/blocks/0', before: 'see v2.x and v3.x', after: 'see v2.x and v3.0' },
  ]);
  assert.deepEqual(versions.doc, [para('see v2.0 and v3.0', 'v2-x')]);
  assert.equal((await replace({ doc: words, old: 'Githubber', new: 'Git$1' })).doc.blocks[0].content[0].value, 'Github and Git$1');

  for (const type of ['heading', 'h2']) {
    const headings = await replace({ doc, old: 'Github', new: 'GitHub', type });
    assert.deepEqual(headings.changes, [{ path: '/blocks/0', before: 'Github notes', after: 'GitHub notes' }], type);
    assert.equal(headings.doc.blocks[1].content[0].value, 'We host on Github, see ');
  }
});

test('a phrase split across marks is counted in split and not changed', async () => {
  const marked = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Git', marks: ['bold'] }, { type: 'text', value: 'hub' }] }] };
  const got = await replace({ doc: marked, old: 'Github', new: 'GitHub' });
  assert.deepEqual([got.count, got.split, got.changes], [0, 1, []]);
  assert.deepEqual(got.doc, marked);
});

test('a bad regex, an empty old, word with regex, an unknown type and bad arguments are InvalidParams', async () => {
  const call = (args) => callTool({}, 'replace', { doc, old: 'Github', new: 'GitHub', ...args });
  await assert.rejects(call({ old: '(', regex: true }), invalid(/old is not a regular expression/));
  await assert.rejects(call({ old: 'x*', regex: true }), invalid(/matches empty text/));
  await assert.rejects(call({ old: '' }), invalid(/old must be the words to replace/));
  await assert.rejects(call({ word: true, regex: true }), invalid(/word cannot go with regex/));
  await assert.rejects(call({ type: 'headng' }), invalid(/unknown block type "headng"; Did you mean "heading"\?/));
  await assert.rejects(call({ word: 'yes' }), invalid(/word must be true or false/));
  await assert.rejects(call({ new: 'Github' }), invalid(/old and new are the same/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github' }), invalid(/replace needs new/));
  await assert.rejects(call({ doc: {} }), invalid(/doc must be/));
  assert.deepEqual(doc, sent);
});
