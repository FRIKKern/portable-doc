// The report tool gives the summary, rows, dead links and orphans portable-doc report --json gives for the same docs as files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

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

// a links b and a #name it lacks; b does not validate and links a; c links a and two .json docs not sent, and nothing links c.
// package.json is on disk where the test runs, so a dead ./package.json shows nothing is read from disk.
const docs = [
  { name: 'a.json', doc: { title: 'Harbour', blocks: [{ id: 'top', type: 'heading', level: 2, text: 'Harbour' }, linked('Moorings', './b.json'), linked('Gone', '#nowhere')] } },
  { name: 'b.json', doc: { title: 'Moorings', blocks: [{ type: 'heading', level: 9, text: 'Moorings' }, linked('Back', './a.json#top')] } },
  { name: 'c.json', doc: { title: 'Tides', blocks: [para('Tides turn twice a day.'), linked('Harbour', 'a.json#top'), linked('Lost', './missing.json#x'), linked('Package', './package.json')] } },
];

const call = async (args) => (await callTool({}, 'report', args)).structuredContent;

test('one invalid doc, one orphan and dead links give the summary and rows portable-doc report --json gives for the same files', async () => {
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched += 1;
    throw new Error('the report tool fetched');
  };
  let reply;
  try {
    reply = await call({ docs });
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(fetched, 0);

  assert.equal(reply.summary.docs, 3);
  assert.ok(reply.summary.problems.validate >= 1);
  assert.deepEqual(reply.orphans, ['c.json']);
  assert.deepEqual(reply.dead_links, [
    { name: 'a.json', path: '/blocks/2', href: '#nowhere' },
    { name: 'c.json', path: '/blocks/2', href: './missing.json#x' },
    { name: 'c.json', path: '/blocks/3', href: './package.json' },
  ]);
  assert.equal(reply.summary.dead_links, 3);
  assert.equal(reply.summary.problems.links, 3);
  assert.deepEqual(reply.docs.map((r) => [r.name, r.links_in, r.links_out]), [['a.json', 2, 1], ['b.json', 1, 1], ['c.json', 0, 1]]);
  assert.deepEqual(reply.docs[1].problems.filter((p) => p.check === 'validate').length > 0, true);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'report-tool-'));
  try {
    for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
    const r = await cli(['report', dir, '--json', '--no-config']);
    assert.equal(r.status, 0, r.stderr);
    const want = JSON.parse(r.stdout);
    const nameOf = (file) => path.relative(dir, file).split(path.sep).join('/');
    assert.deepEqual(reply.summary, { docs: want.summary.docs, problems: want.summary.problems, orphans: want.summary.orphans, dead_links: want.summary.deadLinks });
    assert.deepEqual(
      reply.docs,
      want.docs.map((d) => ({ name: nameOf(d.file), title: d.title, words: d.words, minutes: d.minutes, problems: d.problems, links_in: d.in, links_out: d.out })),
    );
    assert.deepEqual(reply.orphans, want.orphans.map(nameOf));
    assert.deepEqual(
      reply.dead_links.map((d) => [d.name, d.path]),
      want.deadLinks.map((d) => [nameOf(d.file), d.path]),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('one doc is a report of one orphan; no docs, too many, a bad name or a name twice is InvalidParams', async () => {
  const one = await call({ docs: [docs[2]] });
  assert.deepEqual(one.orphans, ['c.json']);
  assert.equal(one.summary.docs, 1);
  await assert.rejects(callTool({}, 'report', { docs: [] }), invalid(/1 to 200/));
  const many = Array.from({ length: 201 }, (_, i) => ({ name: `d${i}.json`, doc: { blocks: [] } }));
  await assert.rejects(callTool({}, 'report', { docs: many }), invalid(/1 to 200/));
  await assert.rejects(callTool({}, 'report', { docs: [{ name: '/etc/a.json', doc: { blocks: [] } }] }), invalid(/not a relative \.json path/));
  await assert.rejects(callTool({}, 'report', { docs: [docs[0], docs[0]] }), invalid(/already the name/));
  await assert.rejects(callTool({}, 'report', { docs: [{ name: 'a.json', doc: 'text' }] }), invalid(/docs\[0\]\.doc must be/));
});
