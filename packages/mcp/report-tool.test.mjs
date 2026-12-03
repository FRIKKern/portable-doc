// SPDX-License-Identifier: Apache-2.0
// The report tool gives the summary and rows portable-doc report --json --no-config gives for the same docs written as files.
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

const para = (content) => ({ type: 'paragraph', content });
const text = (value) => ({ type: 'text', value });
const link = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
// guide does not validate and links home; home links guide, a #name guide lacks and a #name it lacks itself; lone is an orphan.
const docs = [
  { name: 'guide.json', doc: { title: 'Guide', blocks: [{ type: 'nope' }, para([link('./home.json', 'home')])] } },
  { name: 'home.json', doc: { title: 'Home', blocks: [{ type: 'heading', level: 1, text: 'Home' }, para([link('./guide.json', 'the guide'), text(' and '), link('./guide.json#gone', 'a lost part'), text(' and '), link('#nowhere', 'here')])] } },
  { name: 'lone.json', doc: { title: 'Lone', blocks: [para([text('Nobody links to this page.')])] } },
];
for (const { name, doc } of docs) fs.writeFileSync(path.join(tmp, name), JSON.stringify(doc));

async function cli(args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const status = await main(args, io);
  return { status, data: JSON.parse(stdout) };
}

test('three docs give the summary, rows, dead links and orphans report --json gives for them, and nothing is fetched', async () => {
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = async () => (fetched++, new Response(''));
  let reply;
  try {
    reply = await callTool({}, 'report', { docs });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(fetched, 0);
  assert.equal(reply.isError, undefined, reply.content?.[0]?.text);
  const got = reply.structuredContent;
  const { status, data } = await cli(['report', tmp, '--json', '--no-config']);
  assert.equal(status, 0);
  const base = (f) => path.basename(f);
  assert.deepEqual(got.summary, { docs: 3, problems: data.summary.problems, orphans: data.summary.orphans, dead_links: data.summary.deadLinks });
  assert.ok(got.summary.problems.validate > 0 && got.summary.problems.links === 2 && got.summary.dead_links === 2, JSON.stringify(got.summary));
  assert.deepEqual(got.docs, data.docs.map((d) => ({ name: base(d.file), title: d.title, words: d.words, minutes: d.minutes, problems: d.problems, links_in: d.in, links_out: d.out })));
  assert.deepEqual(got.dead_links.map(({ name, path: at }) => ({ name, path: at })), data.deadLinks.map((d) => ({ name: base(d.file), path: d.path })));
  assert.deepEqual(got.dead_links.map((d) => d.href), ['./guide.json#gone', '#nowhere']);
  assert.deepEqual(got.orphans, data.orphans.map(base));
  assert.deepEqual(got.orphans, ['lone.json']);
});

test('a name that is not a relative .json path, a name used twice, or no docs is InvalidParams', async () => {
  const one = docs[2].doc;
  for (const [args, words] of [
    [{ docs: [{ name: '../lone.json', doc: one }] }, /not a relative \.json path/],
    [{ docs: [{ name: 'a.json', doc: one }, { name: 'a.json', doc: one }] }, /already the name of an earlier doc/],
    [{ docs: [] }, /1 to 200/],
  ]) {
    await assert.rejects(callTool({}, 'report', args), (e) => e.code === ErrorCode.InvalidParams && words.test(e.message));
  }
});
