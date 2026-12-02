// The replace tool rewrites words in a doc's text as portable-doc replace --json lists them, leaving addresses and code.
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
const heading = (words) => ({ type: 'heading', level: 2, text: words });
const para = (...content) => ({ type: 'paragraph', content });

const doc = {
  title: 'Github notes',
  blocks: [
    heading('Push to Github'),
    para(text('Use Github for the code, '), text('our repo', [{ type: 'link', href: 'https://example.com/Github' }]), text(' and run '), { type: 'code', value: 'git push Github' }, text('.')),
  ],
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-replace-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

async function cliReplace(sent, args) {
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, JSON.stringify(sent));
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  await main(['replace', ...args, file, '--json'], io);
  return JSON.parse(out).map(({ file: _, ...row }) => row);
}

const replace = async (args) => (await callTool({}, 'replace', args)).structuredContent;

test('the server lists a replace tool beside the others', () => {
  const tool = TOOLS.find((t) => t.name === 'replace');
  assert.ok(tool);
  assert.deepEqual(tool.inputSchema.required, ['doc', 'old', 'new']);
  assert.equal(tool.annotations.readOnlyHint, true);
});

test('Github becomes GitHub in the heading and the paragraph, never in a link address or code, as replace --json lists it', async () => {
  const sent = structuredClone(doc);
  const got = await replace({ doc: sent, old: 'Github', new: 'GitHub' });
  assert.deepEqual(got.changes, [
    { path: '/blocks/0', before: 'Push to Github', after: 'Push to GitHub' },
    { path: '/blocks/1', before: 'Use Github for the code, ', after: 'Use GitHub for the code, ' },
  ]);
  assert.equal(got.count, 2);
  assert.equal(got.split, 0);
  assert.deepEqual(got.changes, await cliReplace(doc, ['Github', 'GitHub']));
  assert.equal(got.doc.blocks[0].text, 'Push to GitHub');
  assert.equal(got.doc.blocks[1].content[0].value, 'Use GitHub for the code, ');
  assert.equal(got.doc.blocks[1].content[1].marks[0].href, 'https://example.com/Github');
  assert.deepEqual(got.doc.blocks[1].content[3], { type: 'code', value: 'git push Github' });
  assert.equal(got.doc.title, 'Github notes', 'the doc title is not block text, as the CLI leaves it');
  assert.deepEqual(sent, doc, 'the doc sent is not changed');
});

test('nothing found gives no changes and the doc as sent', async () => {
  const got = await replace({ doc, old: 'Gitlab', new: 'GitLab' });
  assert.deepEqual(got, { doc, changes: [], count: 0, split: 0 });
});

test('ignore_case matches any case', async () => {
  const got = await replace({ doc: doc.blocks, old: 'github', new: 'GitHub', ignore_case: true });
  assert.equal(got.count, 2);
  assert.equal(got.doc[0].text, 'Push to GitHub');
  assert.equal((await replace({ doc: doc.blocks, old: 'github', new: 'GitHub' })).count, 0);
});

test('word matches only whole words', async () => {
  const sent = [para(text('A cat and a catalog'))];
  const got = await replace({ doc: sent, old: 'cat', new: 'dog', word: true });
  assert.equal(got.count, 1);
  assert.equal(got.doc[0].content[0].value, 'A dog and a catalog');
  assert.deepEqual(got.changes, await cliReplace(sent, ['cat', 'dog', '--word']));
});

test('regex reads old as a pattern and puts its groups into new with $1', async () => {
  const sent = [para(text('Install v2.x or v3.x.'))];
  const got = await replace({ doc: sent, old: 'v(\\d+)\\.x', new: 'v$1.0', regex: true });
  assert.equal(got.doc[0].content[0].value, 'Install v2.0 or v3.0.');
  assert.deepEqual(got.changes, [
    { path: '/blocks/0', before: 'Install v2.x or v3.x.', after: 'Install v2.0 or v3.x.' },
    { path: '/blocks/0', before: 'Install v2.x or v3.x.', after: 'Install v2.x or v3.0.' },
  ]);
  assert.deepEqual(got.changes, await cliReplace(sent, ['v(\\d+)\\.x', 'v$1.0', '--regex']));
});

test('type heading changes only headings', async () => {
  const got = await replace({ doc, old: 'Github', new: 'GitHub', type: 'heading' });
  assert.deepEqual(got.changes, [{ path: '/blocks/0', before: 'Push to Github', after: 'Push to GitHub' }]);
  assert.equal(got.doc.blocks[1].content[0].value, 'Use Github for the code, ');
});

test('a phrase split across neighbouring text leaves is counted in split, not changed', async () => {
  const sent = [para(text('Push to Git'), text('hub', ['bold']))];
  const got = await replace({ doc: sent, old: 'Github', new: 'GitHub' });
  assert.deepEqual(got, { doc: sent, changes: [], count: 0, split: 1 });
});

test('bad arguments are InvalidParams naming them', async () => {
  await assert.rejects(replace({ doc, old: '', new: 'x' }), invalid(/old must hold the words/));
  await assert.rejects(replace({ doc, old: 'Github', new: 'GitHub', word: true, regex: true }), invalid(/word cannot go with regex/));
  await assert.rejects(replace({ doc, old: '(', new: 'x', regex: true }), invalid(/^.*regex: /));
  await assert.rejects(replace({ doc, old: 'a*', new: 'x', regex: true }), invalid(/regex "a\*" matches empty text/));
  await assert.rejects(replace({ doc, old: 'Github', new: 'GitHub', type: 'headng' }), invalid(/unknown block type "headng"; Did you mean heading\?/));
  await assert.rejects(replace({ doc, old: 'Github', new: 'Github' }), invalid(/old and new are the same/));
  await assert.rejects(replace({ doc, old: 'Github', new: 'GitHub', word: 'yes' }), invalid(/word must be true or false/));
  await assert.rejects(replace({ doc: { title: 'x' }, old: 'Github', new: 'GitHub' }), invalid(/doc must be an object with a blocks array/));
});
