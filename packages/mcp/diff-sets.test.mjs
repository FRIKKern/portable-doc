// SPDX-License-Identifier: Apache-2.0
// MCP diff on two lists of { name, doc } gives what portable-doc diff --json gives for two folders
// holding the same docs under those names: added, removed, moved and changed, by the same code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { diffView } from './diff-ids.js';
import { callTool } from './tools.js';

const para = (id, value) => ({ id, type: 'paragraph', content: [{ type: 'text', value }] });
const keep = { title: 'Keep', blocks: [para('k1', 'This note stays as it was.')] };
const edit = { title: 'Edit', blocks: [para('e1', 'The dock opens at six.'), para('e2', 'Bring rope.')] };
const edited = { title: 'Edit', blocks: [para('e1', 'The dock opens at seven.'), para('e2', 'Bring rope.'), para('e3', 'And a fender.')] };
const moved = { title: 'Tides', blocks: [para('t1', 'The tide turns at noon.')] };
const gone = { title: 'Gone', blocks: [para('g1', 'An old note nobody reads.')] };
const fresh = { title: 'Fresh', blocks: [para('f1', 'A new note about moorings.')] };

const a = [{ name: 'keep.json', doc: keep }, { name: 'edit.json', doc: edit }, { name: 'tides.json', doc: moved }, { name: 'gone.json', doc: gone }];
const b = [{ name: 'keep.json', doc: keep }, { name: 'edit.json', doc: edited }, { name: 'guides/tides.json', doc: moved }, { name: 'fresh.json', doc: fresh }];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-diff-sets-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
function folder(name, docs) {
  const dir = path.join(tmp, name);
  for (const d of docs) {
    fs.mkdirSync(path.dirname(path.join(dir, d.name)), { recursive: true });
    fs.writeFileSync(path.join(dir, d.name), JSON.stringify(d.doc));
  }
  return dir;
}

async function cli(args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: true };
  const status = await main(args, io);
  return { stdout, status };
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('two lists give added, removed, moved and changed as diff --json gives for the same docs as two folders', async () => {
  const run = await cli(['diff', folder('old', a), folder('new', b), '--json']);
  assert.equal(run.status, 1);
  const cli_ = JSON.parse(run.stdout);
  const reply = await callTool({}, 'diff', { a, b });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  const out = reply.structuredContent;
  assert.deepEqual(out.added, ['fresh.json']);
  assert.deepEqual(out.removed, ['gone.json']);
  assert.deepEqual(out.moved.map((m) => [m.from, m.to]), [['tides.json', 'guides/tides.json']]);
  assert.deepEqual(out.changed.map((c) => c.name), ['edit.json']);
  assert.deepEqual(out.same, ['keep.json']);
  assert.deepEqual({ added: out.added, removed: out.removed, moved: out.moved, changed: out.changed.map((c) => ({ path: c.name, summary: c.summary })) }, cli_);
  // Each changed doc carries the changes diff on its two docs gives.
  assert.deepEqual(out.changed[0].changes, diffView(edit, edited).changes);
  assert.deepEqual(out.changed[0].summary, { added: 1, removed: 0, moved: 0, changed: 1, doc: false });
});

test('view markdown gives each changed doc\'s Markdown, and ignore_ids applies to each pair', async () => {
  const out = (await callTool({}, 'diff', { a, b, view: 'markdown' })).structuredContent;
  assert.equal(out.changed.length, 1);
  assert.equal(out.changed[0].markdown, diffView(edit, edited, 'markdown').markdown);
  assert.match(out.changed[0].markdown, /\S/);
  assert.equal(out.changed[0].changes, undefined);
  const refilled = { ...keep, blocks: [para('k9', 'This note stays as it was.')] };
  const ids = (ignore_ids) => callTool({}, 'diff', { a: [{ name: 'keep.json', doc: keep }], b: [{ name: 'keep.json', doc: refilled }], ignore_ids });
  assert.deepEqual((await ids(true)).structuredContent, { added: [], removed: [], moved: [], changed: [], same: ['keep.json'] });
  assert.deepEqual((await ids(false)).structuredContent.changed.map((c) => c.name), ['keep.json']);
});

test('a doc and a list together, a bad entry, a name twice or over 200 docs is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'diff', { a: keep, b }), invalid(/both be docs or both be lists of \{ name, doc \}/));
  await assert.rejects(callTool({}, 'diff', { a, b: keep.blocks }), invalid(/both be docs or both be lists/));
  await assert.rejects(callTool({}, 'diff', { a, b: [{ name: 'x.json', doc: 'nope' }] }), invalid(/\bb\[0\]\.doc must be an object with a blocks array/));
  await assert.rejects(callTool({}, 'diff', { a, b: [{ name: '', doc: keep }] }), invalid(/\bb\[0\] must be \{ name, doc \}/));
  await assert.rejects(callTool({}, 'diff', { a, b: [b[0], b[0]] }), invalid(/b names "keep\.json" twice/));
  const many = Array.from({ length: 201 }, (_, i) => ({ name: `n${i}.json`, doc: keep }));
  await assert.rejects(callTool({}, 'diff', { a: many, b }), invalid(/a lists 201 docs; give 1 to 200/));
});
