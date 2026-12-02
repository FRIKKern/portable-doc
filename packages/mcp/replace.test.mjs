// The replace tool rewrites a term across a doc in one call, as portable-doc replace --json lists it and --write writes it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const text = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const para = (id, ...content) => ({ id, type: 'paragraph', content });

const doc = {
  blocks: [
    { id: 'github', type: 'heading', level: 1, text: 'Github guide' },
    para('p', text('Star us on Github, see '), text('the repo', [{ type: 'link', href: 'https://example.com/Github' }]), text(' and run '), { type: 'code', value: 'Github' }),
  ],
};

const call = async (args) => (await callTool({}, 'replace', args)).structuredContent;

test('replace is listed, local, read-only and idempotent, and takes no other argument', () => {
  const tool = TOOLS.find((t) => t.name === 'replace');
  assert.ok(tool, 'tools/list names replace');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.equal(tool.inputSchema.additionalProperties, false);
  assert.deepEqual(tool.inputSchema.required, ['doc', 'old', 'new']);
});

test('Github becomes GitHub in the heading and the paragraph, the id, link href and code left alone, as replace --json lists it', async () => {
  const before = structuredClone(doc);
  const reply = await call({ doc, old: 'Github', new: 'GitHub' });
  assert.deepEqual(doc, before, 'the doc sent is not changed');
  assert.deepEqual(reply.changes, [
    { path: '/blocks/0', before: 'Github guide', after: 'GitHub guide' },
    { path: '/blocks/1', before: 'Star us on Github, see ', after: 'Star us on GitHub, see ' },
  ]);
  assert.equal(reply.count, 2);
  assert.equal(reply.split, 0);
  const want = structuredClone(doc);
  want.blocks[0].text = 'GitHub guide';
  want.blocks[1].content[0].value = 'Star us on GitHub, see ';
  assert.deepEqual(reply.doc, want);
  assert.equal(reply.doc.blocks[0].id, 'github');
  assert.equal(reply.doc.blocks[1].content[1].marks[0].href, 'https://example.com/Github');
  assert.equal(reply.doc.blocks[1].content[3].value, 'Github');

  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => JSON.stringify(doc), stdinIsTTY: false };
  assert.equal(await main(['replace', 'Github', 'GitHub', '-', '--json'], io), 1);
  assert.deepEqual(JSON.parse(stdout).map(({ file: _, ...row }) => row), reply.changes);
});

test('a phrase split across marks is counted in split, not changed; nothing to change gives the doc as sent', async () => {
  const bold = { blocks: [para('b', text('Git'), text('hub', ['bold']), text(' rocks'))] };
  const reply = await call({ doc: bold, old: 'Github', new: 'GitHub' });
  assert.deepEqual(reply, { doc: bold, changes: [], count: 0, split: 1 });
});

test('ignore_case, word, regex with $1 and type heading', async () => {
  assert.equal((await call({ doc, old: 'github', new: 'GitHub', ignore_case: true })).count, 2);
  assert.equal((await call({ doc, old: 'github', new: 'GitHub' })).count, 0);

  const words = { blocks: [para('w', text('Github and Githubber'))] };
  const word = await call({ doc: words, old: 'Github', new: 'GitHub', word: true });
  assert.equal(word.doc.blocks[0].content[0].value, 'GitHub and Githubber');
  assert.equal(word.count, 1);

  const versions = { blocks: [para('v2-x', text('see v2.x and v3.x'))] };
  const regex = await call({ doc: versions, old: 'v(\\d+)\\.x', new: 'v$1.0', regex: true });
  assert.equal(regex.doc.blocks[0].content[0].value, 'see v2.0 and v3.0');
  assert.deepEqual(regex.changes.map((c) => c.after), ['see v2.0 and v3.x', 'see v2.x and v3.0']);
  assert.equal(regex.doc.blocks[0].id, 'v2-x');

  const heading = await call({ doc, old: 'Github', new: 'GitHub', type: 'heading' });
  assert.deepEqual(heading.changes.map((c) => c.path), ['/blocks/0']);
  assert.equal(heading.doc.blocks[1].content[0].value, 'Star us on Github, see ');
});

test('a bad regex, an empty old, word with regex and an unknown type are InvalidParams naming it', async () => {
  await assert.rejects(callTool({}, 'replace', { doc, old: '(', new: 'x', regex: true }), invalid(/^regex: /));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'a*', new: 'x', regex: true }), invalid(/matches empty text/));
  await assert.rejects(callTool({}, 'replace', { doc, old: '', new: 'x' }), invalid(/old .*not empty/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github', new: 'x', word: true, regex: true }), invalid(/word cannot go with regex/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github', new: 'x', type: 'headin' }), invalid(/unknown block type "headin"; Did you mean "heading"\?/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github', new: 'x', type: 'zzzzzzzz' }), invalid(/unknown block type "zzzzzzzz"; the blocks tool lists them/));
  await assert.rejects(callTool({}, 'replace', { doc: { title: 'no blocks' }, old: 'a', new: 'b' }), invalid(/doc must be/));
});
