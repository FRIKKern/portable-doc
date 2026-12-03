// SPDX-License-Identifier: Apache-2.0
// The report tool gives the summary, rows, dead links and orphans portable-doc report --json gives for the same docs as files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-report-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const text = (value) => ({ type: 'text', value });
const link = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
// home links guide, a #name it lacks (dead) and the web; guide links home#intro; lone is invalid and an orphan.
const docs = [
  { name: 'guide.json', doc: { title: 'Guide', blocks: [{ type: 'paragraph', content: [link('./home.json#intro', 'home')] }] } },
  { name: 'home.json', doc: { title: 'Home', blocks: [{ id: 'intro', type: 'paragraph', content: [link('./guide.json', 'the guide'), text(' and '), link('#nowhere', 'a dead anchor'), text(' and '), link('https://example.com/tides', 'the tides')] }] } },
  { name: 'lone.json', doc: { title: 'Lone', blocks: [{ type: 'nope' }] } },
];
const call = async (args) => (await callTool({}, 'report', args)).structuredContent;

test('report is listed after check', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'check') + 1]?.name, 'report');
});

test('the summary, rows, dead links and orphans equal portable-doc report --json on the same files, and no fetch is made', async () => {
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const r = await cli(['report', dir, '--json', '--no-config']);
  assert.equal(r.status, 0, r.stderr);
  const want = JSON.parse(r.stdout);
  const fetched = [];
  const fetch = globalThis.fetch;
  globalThis.fetch = async (...a) => (fetched.push(a), new Response(''));
  let got;
  try {
    got = await call({ docs });
  } finally {
    globalThis.fetch = fetch;
  }
  assert.deepEqual(fetched, [], 'no web address is fetched');
  const rel = (f) => path.relative(dir, f);
  assert.deepEqual(got.summary, { docs: 3, problems: want.summary.problems, orphans: want.summary.orphans, dead_links: want.summary.deadLinks });
  assert.ok(got.summary.problems.validate > 0 && got.summary.problems.links === 1, JSON.stringify(got.summary));
  assert.equal(got.summary.orphans, 1);
  assert.deepEqual(got.docs, want.docs.map((d) => ({ name: rel(d.file), title: d.title, words: d.words, minutes: d.minutes, problems: d.problems, links_in: d.in, links_out: d.out })));
  assert.deepEqual(got.dead_links, [{ name: 'home.json', path: '/blocks/0', href: '#nowhere' }]);
  assert.deepEqual(want.deadLinks.map((d) => ({ name: rel(d.file), path: d.path })), [{ name: 'home.json', path: '/blocks/0' }]);
  assert.deepEqual(got.orphans, want.orphans.map(rel));
  assert.deepEqual(got.orphans, ['lone.json']);
});

test('a .json address naming no doc sent, or no anchor in the doc it names, is a dead link; other files are not judged', async () => {
  const one = { name: 'a/one.json', doc: { blocks: [{ type: 'paragraph', content: [link('../two.json#top', 'two'), text(' '), link('../gone.json', 'gone'), text(' '), link('../two.json#lost', 'lost'), text(' '), link('chart.png', 'chart')] }] } };
  const two = { name: 'two.json', doc: { blocks: [{ id: 'top', type: 'paragraph', content: [text('Top.')] }] } };
  const got = await call({ docs: [one, two] });
  assert.deepEqual(got.dead_links.map((d) => d.href), ['../gone.json', '../two.json#lost']);
  assert.deepEqual(got.docs.map((d) => [d.name, d.links_in, d.links_out]), [['a/one.json', 0, 2], ['two.json', 2, 0]]);
  assert.deepEqual(got.orphans, ['a/one.json']);
});

test('a name used twice, a name that is not a relative .json path, too many docs or an entry that is not a doc is InvalidParams', async () => {
  const doc = { blocks: [] };
  await assert.rejects(callTool({}, 'report', { docs: [{ name: 'a.json', doc }, { name: 'a.json', doc }] }), invalid(/already the name of an earlier doc/));
  await assert.rejects(callTool({}, 'report', { docs: [{ name: '../a.json', doc }] }), invalid(/not a relative \.json path/));
  await assert.rejects(callTool({}, 'report', { docs: [{ name: 'a.json', doc: 'text' }] }), invalid(/docs\[0\]\.doc must be/));
  const many = Array.from({ length: 201 }, (_, i) => ({ name: `d${i}.json`, doc }));
  await assert.rejects(callTool({}, 'report', { docs: many }), invalid(/1 to 200/));
});
