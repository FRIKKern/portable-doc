// SPDX-License-Identifier: Apache-2.0
// The blame tool: for each block of the newest version sent, the label of the version that last
// changed it, as portable-doc blame --json names the commit for the same versions committed in
// order. Synthetic docs; each git repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';
import { MAX_BLAME_VERSIONS } from './tools/blame.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-blame-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that blame spawns inherits these: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

const p = (id, text) => ({ id, type: 'paragraph', text });
const h = (id, text) => ({ id, type: 'heading', level: 2, text });
const one = { blocks: [h('a', 'Install'), p('b', 'Run the installer first.'), h('c', 'Use'), p('d', 'Open a doc and check it.')] };
const two = { blocks: [h('a', 'Install'), p('b', 'Run npm install first.'), h('c', 'Use'), p('d', 'Open a doc and check it.')] };
// The same doc as two with every block's keys in another order; written re-indented below.
const reformatted = { blocks: two.blocks.map(({ id, type, ...rest }) => ({ ...rest, type, id })) };
const VERSIONS = [
  { label: '1', doc: one },
  { label: '2', doc: two },
  { label: '3', doc: reformatted },
];

const call = (args) => callTool({}, 'blame', args).then((r) => r.structuredContent);
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

let n = 0;
/** blame --json (with `flags`) over `versions` committed in order to guide.json, each commit's subject its label; a version's text is written as is. */
async function cliBlame(versions, flags = []) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'Ada', GIT_AUTHOR_EMAIL: 'a@example.com' } });
  git('init', '-q');
  for (const { label, text } of versions) {
    fs.writeFileSync(path.join(dir, 'guide.json'), text);
    git('add', '.');
    git('commit', '-q', '-m', label);
  }
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const status = await main(['blame', path.join(dir, 'guide.json'), '--json', ...flags], io);
  assert.equal(status, 0, r.stderr);
  return JSON.parse(r.stdout).map(({ path: at, type, words, subject }) => ({ path: at, type, words, label: subject }));
}

test('blame is listed, local, read-only and idempotent, and takes versions, deep and section', () => {
  const tool = TOOLS.find((t) => t.name === 'blame');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['versions', 'deep', 'section']);
  assert.deepEqual(tool.inputSchema.required, ['versions']);
});

test('version 2 edits one paragraph and version 3 only re-indents: that paragraph gets label 2, the rest label 1, as blame --json names the commits', async () => {
  const reply = await call({ versions: VERSIONS });
  assert.deepEqual(reply.blocks.map((r) => [r.path, r.label]), [
    ['/blocks/0', '1'],
    ['/blocks/1', '2'],
    ['/blocks/2', '1'],
    ['/blocks/3', '1'],
  ]);
  assert.deepEqual(reply.blocks[1], { path: '/blocks/1', type: 'paragraph', words: 'Run npm install first.', label: '2' });
  const texts = [JSON.stringify(one), JSON.stringify(two), JSON.stringify(reformatted, null, 4)];
  assert.deepEqual(reply.blocks, await cliBlame(VERSIONS.map(({ label }, i) => ({ label, text: texts[i] }))));
});

test('deep names the version that changed each nested block', async () => {
  const box = (inner) => ({ id: 'box', type: 'callout', slots: { body: [p('x', 'Stays.'), p('y', inner)] } });
  const versions = [
    { label: 'add box', doc: { blocks: [box('Old words.')] } },
    { label: 'edit box', doc: { blocks: [box('New words.')] } },
  ];
  const reply = await call({ versions, deep: true });
  assert.deepEqual(reply.blocks.map((r) => [r.path, r.label]), [
    ['/blocks/0', 'edit box'],
    ['/blocks/0/slots/body/0', 'add box'],
    ['/blocks/0/slots/body/1', 'edit box'],
  ]);
  assert.deepEqual(reply.blocks, await cliBlame(versions.map(({ label, doc }) => ({ label, text: JSON.stringify(doc) })), ['--deep']));
  assert.equal((await call({ versions })).blocks.length, 1);
});

test('section keeps one top-level heading and its blocks; a missing one is InvalidParams naming the closest', async () => {
  const reply = await call({ versions: VERSIONS, section: '#use' });
  assert.deepEqual(reply.blocks.map((r) => r.path), ['/blocks/2', '/blocks/3']);
  await assert.rejects(call({ versions: VERSIONS, section: 'usee' }), invalid(/no section "usee", did you mean "use"\?/));
});

test('a version that is not a doc is skipped, as blame skips such a commit', async () => {
  const versions = [VERSIONS[0], { label: 'broken', doc: 'not a doc' }, VERSIONS[1]];
  const reply = await call({ versions });
  assert.deepEqual(reply.blocks.map((r) => r.label), ['1', '2', '1', '1']);
  const texts = [JSON.stringify(one), '{ not json', JSON.stringify(two)];
  assert.deepEqual(reply.blocks, await cliBlame(versions.map(({ label }, i) => ({ label, text: texts[i] }))));
});

test('one version, more than the cap, an entry without a label, a bad deep and no doc at all are InvalidParams', async () => {
  await assert.rejects(call({ versions: [VERSIONS[0]] }), invalid(/versions must be an array of 2 to 200/));
  await assert.rejects(call({ versions: Array.from({ length: MAX_BLAME_VERSIONS + 1 }, () => VERSIONS[0]) }), invalid(/2 to 200/));
  await assert.rejects(call({ versions: [VERSIONS[0], { doc: two }] }), invalid(/versions\[1\]\.label must be a non-empty string/));
  await assert.rejects(call({ versions: VERSIONS, deep: 'yes' }), invalid(/deep must be true or false/));
  await assert.rejects(call({ versions: [{ label: 'a', doc: 1 }, { label: 'b', doc: {} }] }), invalid(/no version holds a doc/));
});
