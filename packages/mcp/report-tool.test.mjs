// The report tool gives each doc's problems, size and links, the dead links and the orphans, as
// portable-doc report --json gives them for the same docs written as files, with nothing fetched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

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

const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });

// a links b (and its berths anchor), a dead #gone and the web; b links a back; c does not validate and nothing links to it.
const docs = [
  { name: 'a.json', doc: { title: 'Harbour', blocks: [{ id: 'tides', type: 'heading', level: 2, text: 'Tides' }, linked('Berths', './b.json#berths'), linked('Gone', '#gone'), linked('Weather', 'https://example.com/weather')] } },
  { name: 'b.json', doc: { title: 'Berths', blocks: [{ id: 'berths', type: 'heading', level: 2, text: 'Berths' }, para('Tie up at the north pier.'), linked('Back', './a.json')] } },
  { name: 'c.json', doc: { title: 'Broken', blocks: [{ type: 'heading', level: 9, text: 'Too deep' }] } },
];

test('report is listed after check', () => {
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'check') + 1]?.name, 'report');
});

test('report gives the rows, dead links and orphans portable-doc report --json gives for the same files, and fetches nothing', async () => {
  const fetched = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (...call) => {
    fetched.push(call);
    throw new Error('report must not fetch');
  };
  let got;
  try {
    got = (await callTool({}, 'report', { docs })).structuredContent;
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(fetched, []);

  assert.deepEqual(got.dead_links, [{ name: 'a.json', path: '/blocks/2', href: '#gone' }]);
  assert.deepEqual(got.orphans, ['c.json']);
  assert.equal(got.summary.docs, 3);
  assert.equal(got.summary.dead_links, 1);
  assert.equal(got.summary.orphans, 1);
  assert.equal(got.summary.problems.links, 1);
  assert.ok(got.summary.problems.validate > 0);
  assert.deepEqual(got.docs.map((r) => [r.name, r.title, r.links_in, r.links_out]), [['a.json', 'Harbour', 1, 1], ['b.json', 'Berths', 1, 1], ['c.json', 'Broken', 0, 0]]);
  assert.deepEqual(got.docs.map((r) => r.problems.filter((p) => p.check === 'validate').length > 0), [false, false, true]);
  assert.ok(got.docs[1].words >= 5 && got.docs[1].minutes === 1);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-report-tool-'));
  try {
    for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
    const r = await cli(['report', dir, '--json', '--no-config']);
    assert.equal(r.status, 0, r.stderr);
    const want = JSON.parse(r.stdout);
    const rel = (f) => path.relative(dir, path.resolve(f)).split(path.sep).join('/');
    assert.deepEqual(got.summary, { docs: want.summary.docs, problems: want.summary.problems, orphans: want.summary.orphans, dead_links: want.summary.deadLinks });
    assert.deepEqual(
      got.docs,
      want.docs.map((d) => ({ name: rel(d.file), title: d.title, words: d.words, minutes: d.minutes, problems: d.problems, links_in: d.in, links_out: d.out })),
    );
    assert.deepEqual(got.dead_links.map((d) => [d.name, d.path]), want.deadLinks.map((d) => [rel(d.file), d.path]));
    assert.deepEqual(got.orphans, want.orphans.map(rel));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a folder holding a doc sent counts as there, a missing doc or its anchor is a dead link', async () => {
  const set = [
    { name: 'index.json', doc: { blocks: [linked('Guide', './guide/'), linked('Setup', 'guide/setup.json#install'), linked('Nope', 'guide/setup.json#nope'), linked('Gone', '../gone.json')] } },
    { name: 'guide/setup.json', doc: { blocks: [{ id: 'install', type: 'heading', level: 2, text: 'Install' }] } },
  ];
  const got = (await callTool({}, 'report', { docs: set })).structuredContent;
  assert.deepEqual(got.dead_links.map((d) => d.href), ['guide/setup.json#nope', '../gone.json']);
  assert.deepEqual(got.orphans, ['index.json']);
});

test('one doc is enough; a bad name, a name used twice or a doc that is not a doc is InvalidParams', async () => {
  const one = (await callTool({}, 'report', { docs: [docs[1]] })).structuredContent;
  assert.deepEqual(one.summary.docs, 1);
  await assert.rejects(callTool({}, 'report', { docs: [{ name: '../a.json', doc: docs[0].doc }] }), invalid(/relative \.json path/));
  await assert.rejects(callTool({}, 'report', { docs: [docs[0], { ...docs[1], name: 'a.json' }] }), invalid(/already the name/));
  await assert.rejects(callTool({}, 'report', { docs: [{ name: 'a.json', doc: 'text' }] }), invalid(/docs\[0\]\.doc must be/));
});
