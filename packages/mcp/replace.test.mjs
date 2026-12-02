// The replace tool rewrites a doc's words as portable-doc replace --write does, listing the rows replace --json gives.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

// The CLI on `doc` piped to stdin: { status, out } with stdout parsed as JSON.
async function cli(args, doc) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => JSON.stringify(doc), stdinIsTTY: false };
  const status = await main(args, io);
  return { status, out: JSON.parse(stdout) };
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};
const call = async (args) => (await callTool({}, 'replace', args)).structuredContent;

const guide = {
  blocks: [
    { id: 'top', type: 'heading', level: 1, text: 'Github sign-in' },
    {
      id: 'p',
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Sign in with Github, then open ' },
        { type: 'text', value: 'the repo', marks: [{ type: 'link', href: 'https://example.com/Github' }] },
        { type: 'text', value: ' and run ' },
        { type: 'code', value: 'Github login' },
      ],
    },
  ],
};

test('replace comes after split, local, read-only and idempotent', () => {
  const at = TOOLS.findIndex((t) => t.name === 'split');
  assert.equal(TOOLS[at + 1].name, 'replace');
  assert.deepEqual(TOOLS[at + 1].annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.equal(TOOLS[at + 1].inputSchema.additionalProperties, false);
});

test('Github becomes GitHub in the heading and paragraph only, two changes, the href and code untouched, as replace --json lists them', async () => {
  const before = structuredClone(guide);
  const reply = await call({ doc: guide, old: 'Github', new: 'GitHub' });
  assert.deepEqual(reply.changes, [
    { path: '/blocks/0', before: 'Github sign-in', after: 'GitHub sign-in' },
    { path: '/blocks/1', before: 'Sign in with Github, then open ', after: 'Sign in with GitHub, then open ' },
  ]);
  assert.equal(reply.count, 2);
  assert.equal(reply.split, 0);
  assert.equal(reply.doc.blocks[0].text, 'GitHub sign-in');
  const [words, link, , code] = reply.doc.blocks[1].content;
  assert.equal(words.value, 'Sign in with GitHub, then open ');
  assert.equal(link.marks[0].href, 'https://example.com/Github');
  assert.deepEqual(code, { type: 'code', value: 'Github login' });
  assert.deepEqual(guide, before, 'the doc sent is not changed');
  const shell = await cli(['replace', 'Github', 'GitHub', '-', '--json'], guide);
  assert.equal(shell.status, 1);
  assert.deepEqual(reply.changes, shell.out.map(({ file, ...row }) => row));
  const again = await call({ doc: reply.doc, old: 'Github', new: 'GitHub' });
  assert.deepEqual(again.changes, []);
  assert.equal(again.count, 0);
  assert.deepEqual(again.doc, reply.doc);
});

test('ignore_case, word, regex with $1 and type heading work as the CLI flags do', async () => {
  const mixed = { blocks: [{ type: 'paragraph', text: 'GITHUB and github and githubber' }] };
  const loose = await call({ doc: mixed, old: 'github', new: 'GitHub', ignore_case: true });
  assert.equal(loose.doc.blocks[0].text, 'GitHub and GitHub and GitHubber');
  assert.equal(loose.count, 3);
  const whole = await call({ doc: mixed, old: 'github', new: 'GitHub', ignore_case: true, word: true });
  assert.equal(whole.doc.blocks[0].text, 'GitHub and GitHub and githubber');
  assert.equal(whole.count, 2);

  const versions = { blocks: [{ type: 'paragraph', text: 'Use v2.x or v3.x.' }] };
  const regex = await call({ doc: versions, old: 'v(\\d+)\\.x', new: 'v$1.0', regex: true });
  assert.equal(regex.doc.blocks[0].text, 'Use v2.0 or v3.0.');
  assert.deepEqual(regex.changes.map((c) => c.after), ['Use v2.0 or v3.x.', 'Use v2.x or v3.0.']);
  assert.deepEqual(regex.changes, (await cli(['replace', 'v(\\d+)\\.x', 'v$1.0', '-', '--regex', '--json'], versions)).out.map(({ file, ...row }) => row));

  const headed = await call({ doc: guide, old: 'Github', new: 'GitHub', type: 'heading' });
  assert.deepEqual(headed.changes.map((c) => c.path), ['/blocks/0']);
  assert.equal(headed.doc.blocks[1].content[0].value, 'Sign in with Github, then open ');
  assert.deepEqual((await call({ doc: guide, old: 'Github', new: 'GitHub', type: 'h2' })).changes.map((c) => c.path), ['/blocks/0']);
});

test('a phrase split across a bold leaf and a plain one is counted in split, not changed', async () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Git', marks: ['bold'] }, { type: 'text', value: 'hub' }] }] };
  const reply = await call({ doc, old: 'Github', new: 'GitHub' });
  assert.deepEqual(reply, { doc, changes: [], count: 0, split: 1 });
});

test('an empty old, a bad regex, word with regex, an unknown type and a doc that is not a doc are InvalidParams naming it', async () => {
  const doc = guide;
  await assert.rejects(callTool({}, 'replace', { doc, old: '', new: 'x' }), invalid(/old must be non-empty/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github', new: 'Github' }), invalid(/old and new are the same/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Git(', new: 'x', regex: true }), invalid(/^regex: /));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'a*', new: 'x', regex: true }), invalid(/regex: "a\*" matches empty text/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github', new: 'x', word: true, regex: true }), invalid(/word cannot go with regex/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github', new: 'x', type: 'headng' }), invalid(/unknown block type "headng"; did you mean heading\?/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github', new: 'x', type: 'zzzzzzzz' }), invalid(/unknown block type "zzzzzzzz"; the blocks tool lists them/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github', new: 'x', word: 'yes' }), invalid(/word must be true or false/));
  await assert.rejects(callTool({}, 'replace', { doc: 'guide', old: 'Github', new: 'x' }), invalid(/doc must be an object with a blocks array/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github' }), invalid(/replace needs new/));
});

test('a doc that does not validate after the rewrite is a tool error with the validator errors', async () => {
  const doc = { blocks: [{ type: 'no-such-block', text: 'Github' }] };
  const reply = await callTool({}, 'replace', { doc, old: 'Github', new: 'GitHub' });
  assert.equal(reply.isError, true);
  assert.match(reply.structuredContent.error, /does not validate/);
  assert.ok(reply.structuredContent.errors.some((e) => e.code === 'unknown_block_type'));
});
