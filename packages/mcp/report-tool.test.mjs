// SPDX-License-Identifier: Apache-2.0
// The report tool gives the summary, rows, dead links and orphans portable-doc report --json gives for the same docs as files. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-report-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (value) => ({ type: 'text', value });
const link = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const para = (...content) => ({ type: 'paragraph', content });

// home links guide and a #gone anchor it does not have; guide links home but does not validate; lone is linked by none.
const docs = [
  { name: 'home.json', doc: { title: ' Home ', blocks: [para(text('Read the '), link('./guide.json', 'guide'), text(' and the '), link('#gone', 'missing part'), text('.'))] } },
  { name: 'guide.json', doc: { title: 'Guide', blocks: [{ type: 'heading', level: 9, content: [text('Guide')] }, para(text('Back '), link('./home.json', 'home'), text('.'))] } },
  { name: 'lone.json', doc: { title: 'Lone', blocks: [para(text('Nothing links here.'))] } },
];

test('three docs give the summary, rows, dead links and orphans report --json gives for them as files', async () => {
  let fetched = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetched += 1;
    throw new Error('no fetch');
  };
  let reply;
  try {
    reply = await callTool({}, 'report', { docs });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(fetched, 0, 'report fetches nothing');
  assert.equal(reply.isError, undefined);
  const got = reply.structuredContent;

  // The documented counts.
  assert.equal(got.summary.docs, 3);
  assert.ok(got.summary.problems.validate > 0, JSON.stringify(got.summary));
  assert.equal(got.summary.problems.links, 1);
  assert.equal(got.summary.orphans, 1);
  assert.equal(got.summary.dead_links, 1);
  assert.deepEqual(got.dead_links, [{ name: 'home.json', path: '/blocks/0', href: '#gone', message: '#gone is not there' }]);
  assert.deepEqual(got.orphans, ['lone.json']);
  assert.deepEqual(got.docs.map((d) => [d.name, d.title, d.links_in, d.links_out]), [['home.json', 'Home', 1, 1], ['guide.json', 'Guide', 1, 1], ['lone.json', 'Lone', 0, 0]]);

  // The same docs written as files, reported by the CLI.
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  for (const d of docs) fs.writeFileSync(path.join(dir, d.name), JSON.stringify(d.doc));
  const r = await cli(['report', ...docs.map((d) => path.join(dir, d.name)), '--json', '--no-config']);
  assert.equal(r.status, 0, r.stderr);
  const want = JSON.parse(r.stdout);
  const nameOf = (file) => path.relative(dir, file);
  assert.deepEqual(got.summary, { docs: want.summary.docs, problems: want.summary.problems, orphans: want.summary.orphans, dead_links: want.summary.deadLinks });
  assert.deepEqual(
    got.docs,
    want.docs.map((d) => ({ name: nameOf(d.file), title: d.title, words: d.words, minutes: d.minutes, problems: d.problems, links_in: d.in, links_out: d.out })),
  );
  assert.deepEqual(got.dead_links.map(({ href, ...rest }) => rest), want.deadLinks.map((d) => ({ name: nameOf(d.file), path: d.path, message: d.message })));
  assert.deepEqual(got.orphans, want.orphans.map(nameOf));
});

test('a name that is not a relative .json path, or one used twice, is InvalidParams naming it', async () => {
  const invalid = (pattern) => (e) => (assert.equal(e.code, ErrorCode.InvalidParams, e.message), assert.match(e.message, pattern), true);
  await assert.rejects(callTool({}, 'report', { docs: [{ name: '../up.json', doc: docs[0].doc }] }), invalid(/docs\[0\]\.name "\.\.\/up\.json"/));
  await assert.rejects(callTool({}, 'report', { docs: [docs[0], docs[0]] }), invalid(/docs\[1\]\.name "home\.json" is already/));
  await assert.rejects(callTool({}, 'report', { docs: [{ name: 'a.json', doc: 'text' }] }), invalid(/docs\[0\]\.doc must be/));
});
