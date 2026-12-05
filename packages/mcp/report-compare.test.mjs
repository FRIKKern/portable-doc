// SPDX-License-Identifier: Apache-2.0
// The report tool's save gives the report report --save writes, and compare gives the changes report --compare
// --json gives against it: docs added and removed, problems new and fixed, dead links, words. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-report-compare-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const para = (id, text) => ({ id, type: 'paragraph', text });
const link = (id, href) => ({ id, type: 'paragraph', content: [{ type: 'text', value: 'see the page', marks: [{ type: 'link', href }] }] });
// Before: a.json with two repeated words, b.json. After: both fixed and a.json grown, a dead link in b.json, c.json added.
const BEFORE = [
  { name: 'a.json', doc: { title: 'Harbour', blocks: [para('one', 'Moor the the boat.'), para('two', 'Check the the tide.')] } },
  { name: 'b.json', doc: { title: 'Tides', blocks: [para('one', 'High water comes twice a day.')] } },
];
const AFTER = [
  { name: 'a.json', doc: { title: 'Harbour', blocks: [para('one', 'Moor the boat.'), para('two', 'Check the tide.'), para('three', 'Coil the rope and stow the oars before the wind turns.')] } },
  { name: 'b.json', doc: { title: 'Tides', blocks: [para('one', 'High water comes twice a day.'), link('two', './gone.json')] } },
  { name: 'c.json', doc: { title: 'Ropes', blocks: [para('one', 'Knots.')] } },
];

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const report = async (args) => {
  const reply = await callTool({}, 'report', args);
  assert.equal(reply.isError, undefined, reply.content?.[0]?.text);
  return reply.structuredContent;
};

// The changes with each file named by its base name, as the CLI names files by their path.
const based = (c) => {
  const f = (x) => ({ ...x, file: path.basename(x.file) });
  return {
    docs: { added: c.docs.added.map((x) => path.basename(x)), removed: c.docs.removed.map((x) => path.basename(x)) },
    problems: { new: c.problems.new.map(f), fixed: c.problems.fixed.map(f) },
    deadLinks: { new: c.deadLinks.new.map(f), fixed: c.deadLinks.fixed.map(f) },
    words: { ...c.words, docs: c.words.docs.map(f) },
  };
};

test('save gives a report --compare reads, and compare gives the changes report --compare --json gives on the same docs', async () => {
  const first = await report({ docs: BEFORE, save: true });
  assert.equal(first.saved.kind, 'portable-doc report');
  assert.equal(first.saved.version, 1);
  assert.deepEqual(first.saved.docs.map((d) => d.file), ['a.json', 'b.json']);
  assert.equal(first.changes, undefined);
  assert.equal((await report({ docs: BEFORE })).saved, undefined, 'no saved without save');

  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  const put = (docs) => { for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc)); };
  put(BEFORE);
  const savedFile = path.join(tmp, 'saved.json');
  const saving = await cli(['report', dir, '--no-config', '--save', savedFile]);
  assert.equal(saving.status, 0, saving.stderr);
  put(AFTER);
  const json = await cli(['report', dir, '--no-config', '--compare', savedFile, '--json']);
  assert.equal(json.status, 0, json.stderr);
  const want = based(JSON.parse(json.stdout).changes);

  const now = await report({ docs: AFTER, compare: first.saved });
  assert.deepEqual(now.changes, want);
  assert.deepEqual(now.changes.docs, { added: ['c.json'], removed: [] });
  assert.equal(now.changes.problems.fixed.length, 2);
  assert.equal(now.changes.deadLinks.new.length, 1);
  assert.ok(now.changes.words.after > now.changes.words.before);
  assert.ok(now.summary && now.docs.length === 3, 'the report itself is still given');

  // A file report --save wrote is taken too, its docs matched by file name, and a saved report round-trips through JSON.
  const fromFile = await report({ docs: AFTER, compare: JSON.parse(fs.readFileSync(savedFile, 'utf8')) });
  assert.equal(fromFile.changes.docs.removed.length, 2, 'the CLI named its files by their path');
  const again = await report({ docs: AFTER, compare: JSON.parse(JSON.stringify(first.saved)) });
  assert.deepEqual(again.changes, now.changes);
});

test('a compare value that is not a saved report is InvalidParams', async () => {
  for (const compare of [{}, { kind: 'portable-doc report' }, { kind: 'something else', docs: [] }, [], 'saved.json']) {
    await assert.rejects(callTool({}, 'report', { docs: BEFORE, compare }), (e) => e.code === ErrorCode.InvalidParams && /compare/.test(e.message), JSON.stringify(compare));
  }
});
