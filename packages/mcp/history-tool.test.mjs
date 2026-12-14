// SPDX-License-Identifier: Apache-2.0
// The history tool gives, for versions it is sent, the rows portable-doc history --json gives for the
// same versions as commits: the same versions are committed to a throwaway repo under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { threadCpu, threadMicrosSince } from '../../scripts/lib/thread-cpu.mjs';
import { callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-history-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that history spawns inherits these: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: empty,
  GIT_CEILING_DIRECTORIES: tmp,
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
});

const h = (text) => ({ type: 'heading', level: 2, text });
const p = (id, text) => ({ id, type: 'paragraph', text });
const [install, usage, node] = [p('i', 'Run npm install to set it up.'), p('u', 'Call the tool with a file.'), p('n', 'Node 20 or later is needed.')];
// v2 adds a paragraph to Install; v3 rewords the Install heading and moves that paragraph under Usage.
const VERSIONS = [
  { label: 'v1', doc: { blocks: [h('Install'), install, h('Usage'), usage] } },
  { label: 'v2', doc: { blocks: [h('Install'), install, node, h('Usage'), usage] } },
  { label: 'v3', doc: { blocks: [h('Installing'), install, h('Usage'), usage, node] } },
];

let n = 0;
/** A repo holding doc.json with one commit per version, its label the subject; the file's path. */
function repo(versions) {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q');
  for (const { label, doc } of versions) {
    fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
    git('add', '.');
    git('commit', '-q', '-m', label);
  }
  return path.join(dir, 'doc.json');
}

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['history', ...args, '--json'], io);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const tool = async (args) => {
  const reply = await callTool({}, 'history', args);
  assert.equal(reply.isError, undefined, reply.content?.[0]?.text);
  return reply.structuredContent.rows;
};

test('three versions give the rows history --json gives for three commits of them', async () => {
  const rows = await tool({ versions: VERSIONS });
  const file = repo(VERSIONS);
  const theirs = (await cli([file])).map(({ subject, words, blocks, note }) => ({ label: subject, words, blocks, note }));
  assert.deepEqual(rows, theirs);
  assert.deepEqual(rows.map((r) => r.label), ['v3', 'v2', 'v1']);
  assert.deepEqual(rows[1].blocks, { added: 1, removed: 0, moved: 0, changed: 0 });
  assert.ok(rows[1].words.added > 0 && rows[1].words.removed === 0, JSON.stringify(rows[1]));
  assert.ok(rows[0].blocks.moved + rows[0].blocks.changed > 0, JSON.stringify(rows[0]));
});

test('section follows the reworded heading back to where it first appears, as history --section does', async () => {
  const file = repo(VERSIONS);
  for (const key of ['#installing', '/blocks/0']) {
    const rows = await tool({ versions: VERSIONS, section: key });
    const theirs = (await cli([file, '--section', key])).map(({ subject, heading, words }) => ({ label: subject, heading, words }));
    assert.deepEqual(rows, theirs, key);
    assert.deepEqual(rows.map((r) => r.label), ['v3', 'v2', 'v1'], key);
    assert.deepEqual(rows.map((r) => r.heading), ['Installing', 'Install', 'Install'], key);
  }
});

test('a version that is not a doc gets a note, as a commit that is not a doc does', async () => {
  const versions = [VERSIONS[0], { label: 'broken', doc: 'not a doc' }, VERSIONS[1]];
  const rows = await tool({ versions });
  assert.deepEqual(rows.map((r) => [r.label, r.note]), [['v2', 'not a doc at the version before'], ['broken', 'not a doc at this version'], ['v1', null]]);
  assert.deepEqual(rows.slice(0, 2).map((r) => [r.words, r.blocks]), [[null, null], [null, null]]);
  const theirs = await cli([repo(versions)]);
  assert.deepEqual(theirs.map((r) => r.note), ['not a doc at the commit before', 'not a doc at this commit', null]);
  // With section, the version that is not a doc is passed over.
  assert.deepEqual((await tool({ versions, section: '#install' })).map((r) => r.label), ['v2', 'v1']);
});

test('fewer than 2 or more than 200 versions, a bad entry and a missing section are InvalidParams', async () => {
  const refused = (args, words) => assert.rejects(callTool({}, 'history', args), (e) => e.code === ErrorCode.InvalidParams && words.test(e.message));
  await refused({ versions: Array.from({ length: 201 }, (_, i) => ({ label: `v${i}`, doc: VERSIONS[0].doc })) }, /2 to 200/);
  await refused({ versions: [VERSIONS[0]] }, /2 to 200/);
  await refused({ versions: [VERSIONS[0], { doc: VERSIONS[1].doc }] }, /versions\[1\]\.label/);
  await refused({ versions: [VERSIONS[0], { label: 'v2' }] }, /versions\[1\] needs doc/);
  await refused({ versions: VERSIONS, section: '#nowhere' }, /no section "#nowhere"/);
  assert.equal((await tool({ versions: Array.from({ length: 200 }, (_, i) => ({ label: `v${i}`, doc: VERSIONS[0].doc })) })).length, 200);
});

test('200 long versions share one word-diff budget and answer in under 2 s', async () => {
  // 9,000 words; each version rewrites words 4000 and 4999, so each pair word-diffs a 1,000-word run.
  const words = Array.from({ length: 9000 }, (_, i) => `w${i}`);
  const versions = Array.from({ length: 200 }, (_, k) => {
    const text = words.map((w, i) => (i === 4000 || i === 4999 ? `x${k}` : w)).join(' ');
    return { label: `v${k}`, doc: { blocks: [p('long', text)] } };
  });
  const started = threadCpu();
  const rows = await tool({ versions });
  withinBudget(2000, threadMicrosSince(started), '200 long versions');
  assert.equal(rows.length, 200);
  // The oldest pairs are word-diffed; past the shared budget, the changed run counts whole, as diff counts it.
  assert.deepEqual(rows.at(-2).words, { added: 2, removed: 2 });
  assert.deepEqual(rows[0].words, { added: 1000, removed: 1000 });
  assert.deepEqual(rows[0].blocks, { added: 0, removed: 0, moved: 0, changed: 1 });
});
