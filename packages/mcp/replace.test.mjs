// The replace tool rewrites words across a doc as portable-doc replace does: text only, never ids, addresses or code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const doc = {
  title: 'Notes',
  blocks: [
    { id: 'h', type: 'heading', level: 2, text: 'Github setup' },
    para(text('Push to Github, then open '), text('the repo', [{ type: 'link', href: 'https://github.com/Github/app' }]), text(' and run '), { type: 'code', value: 'git push Github' }),
  ],
};
const sent = structuredClone(doc);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-replace-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const replace = async (args) => (await callTool({}, 'replace', args)).structuredContent;

test('replace is listed with its arguments', () => {
  const tool = TOOLS.find((t) => t.name === 'replace');
  assert.ok(tool, 'no replace tool');
  assert.deepEqual(tool.inputSchema.required, ['doc', 'old', 'new']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'old', 'new', 'ignore_case', 'word', 'regex', 'type']);
});

test('Github becomes GitHub in the heading and the paragraph, the link address and the code left alone', async () => {
  const reply = await replace({ doc, old: 'Github', new: 'GitHub' });
  assert.deepEqual(reply.changes, [
    { path: '/blocks/0', before: 'Github setup', after: 'GitHub setup' },
    { path: '/blocks/1', before: 'Push to Github, then open ', after: 'Push to GitHub, then open ' },
  ]);
  assert.equal(reply.count, 2);
  assert.equal(reply.split, 0);
  assert.equal(reply.doc.blocks[0].text, 'GitHub setup');
  assert.equal(reply.doc.blocks[0].id, 'h');
  const [first, link, , code] = reply.doc.blocks[1].content;
  assert.equal(first.value, 'Push to GitHub, then open ');
  assert.equal(link.marks[0].href, 'https://github.com/Github/app');
  assert.deepEqual(code, { type: 'code', value: 'git push Github' });
  assert.deepEqual(doc, sent, 'the doc sent is not changed');
});

test('the changes are the rows portable-doc replace --json lists, without their file', async () => {
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  await main(['replace', 'Github', 'GitHub', file, '--json'], io);
  const rows = JSON.parse(out).filter((r) => Object.hasOwn(r, 'path')).map(({ path: p, before, after: a }) => ({ path: p, before, after: a }));
  assert.deepEqual((await replace({ doc, old: 'Github', new: 'GitHub' })).changes, rows);
});

test('ignore_case, word, regex with $1, type and split work as the CLI flags do', async () => {
  assert.equal((await replace({ doc, old: 'github', new: 'GitHub' })).count, 0);
  const folded = await replace({ doc, old: 'github', new: 'GitHub', ignore_case: true });
  assert.equal(folded.count, 2);
  assert.equal(folded.doc.blocks[1].content[1].marks[0].href, 'https://github.com/Github/app');

  const words = await replace({ doc: [para(text('Github and Githubber'))], old: 'Github', new: 'GitHub', word: true });
  assert.equal(words.doc[0].content[0].value, 'GitHub and Githubber');
  assert.equal(words.count, 1);

  const versions = await replace({ doc: [para(text('Use v2.x or v3.x now'))], old: 'v(\\d+)\\.x', new: 'v$1.0', regex: true });
  assert.equal(versions.doc[0].content[0].value, 'Use v2.0 or v3.0 now');
  assert.deepEqual(versions.changes.map((c) => c.after), ['Use v2.0 or v3.x now', 'Use v2.x or v3.0 now']);

  const headings = await replace({ doc, old: 'Github', new: 'GitHub', type: 'heading' });
  assert.deepEqual(headings.changes.map((c) => c.path), ['/blocks/0']);
  assert.equal(headings.doc.blocks[1].content[0].value, 'Push to Github, then open ');
  assert.deepEqual((await replace({ doc, old: 'Github', new: 'GitHub', type: 'h2' })).changes, headings.changes);

  const split = await replace({ doc: [para(text('Git', ['bold']), text('hub here'))], old: 'Github', new: 'GitHub' });
  assert.deepEqual([split.count, split.split], [0, 1]);
});

test('bad arguments are InvalidParams naming what is wrong', async () => {
  await assert.rejects(callTool({}, 'replace', { doc, old: '', new: 'x' }), invalid(/old must be non-empty/));
  await assert.rejects(callTool({}, 'replace', { doc, old: '(', new: 'x', regex: true }), invalid(/regex: Invalid regular expression/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'a*', new: 'x', regex: true }), invalid(/matches empty text/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'a', new: 'x', regex: true, word: true }), invalid(/word cannot go with regex/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'a', new: 'x', type: 'headng' }), invalid(/unknown block type "headng"; Did you mean heading\?/));
  await assert.rejects(callTool({}, 'replace', { doc: 'x', old: 'a', new: 'b' }), invalid(/doc must be/));
});
