// SPDX-License-Identifier: Apache-2.0
// The report tool gives the summary, rows, dead links and orphans portable-doc report --json gives for the same docs as files.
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

const link = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const head = (id, value) => ({ id, type: 'heading', level: 2, content: [{ type: 'text', value }] });

// home links guide (to its #setup) and back to its own #top, which is missing; guide links home; lone is invalid and nothing links it.
const docs = [
  { name: 'home.json', doc: { title: ' Home ', blocks: [head('intro', 'Intro'), link('The guide', './guide/guide.json#setup'), link('Back to the top', '#top')] } },
  { name: 'guide/guide.json', doc: { title: 'Guide', blocks: [head('setup', 'Setup'), link('Home', '../home.json')] } },
  { name: 'lone.json', doc: { title: 'Lone', blocks: [{ type: 'nope' }] } },
];
const call = async (args) => callTool({}, 'report', args);

test('report is local and read-only and takes only docs', () => {
  const tool = TOOLS.find((t) => t.name === 'report');
  assert.ok(tool, 'tools/report.js is listed');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['docs']);
  assert.equal(tool.inputSchema.properties.docs.maxItems, 200);
});

test('three docs: one invalid, one orphan, one dead #link, counted in the summary and the rows', async () => {
  const reply = (await call({ docs })).structuredContent;
  assert.equal(reply.summary.docs, 3);
  assert.equal(reply.summary.problems.links, 1);
  assert.ok(reply.summary.problems.validate > 0, JSON.stringify(reply.summary));
  assert.equal(reply.summary.orphans, 1);
  assert.equal(reply.summary.dead_links, 1);
  assert.deepEqual(reply.orphans, ['lone.json']);
  assert.deepEqual(reply.dead_links, [{ name: 'home.json', path: '/blocks/2', href: '#top' }]);
  assert.deepEqual(reply.docs.map((r) => [r.name, r.title, r.links_in, r.links_out]), [['home.json', 'Home', 1, 1], ['guide/guide.json', 'Guide', 1, 1], ['lone.json', 'Lone', 0, 0]]);
  assert.ok(reply.docs[2].problems.some((p) => p.check === 'validate'));
  assert.deepEqual(reply.docs[0].problems.filter((p) => p.check === 'links'), [{ check: 'links', rule: 'missing', path: '/blocks/2', message: '#top is not there' }]);
  assert.ok(reply.docs.every((r) => Number.isInteger(r.words) && Number.isInteger(r.minutes)));
});

test('matches portable-doc report --json --no-config on the same docs written as files', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-report-')));
  try {
    const files = docs.map(({ name, doc }) => {
      const file = path.join(dir, ...name.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(doc));
      return file;
    });
    const rel = (f) => path.relative(dir, path.resolve(f)).split(path.sep).join('/');
    const r = await cli(['report', ...files, '--json', '--no-config']);
    assert.equal(r.status, 0, r.stderr);
    const want = JSON.parse(r.stdout);
    const got = (await call({ docs })).structuredContent;
    const { deadLinks, ...counts } = want.summary;
    assert.deepEqual(got.summary, { ...counts, dead_links: deadLinks });
    assert.deepEqual(got.docs, want.docs.map(({ file, in: linksIn, out, ...row }) => ({ name: rel(file), ...row, links_in: linksIn, links_out: out })));
    assert.deepEqual(got.dead_links.map((d) => [d.name, d.path]), want.deadLinks.map((d) => [rel(d.file), d.path]));
    assert.deepEqual(got.orphans, want.orphans.map(rel));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a stubbed fetch is never called', async () => {
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = async () => {
    fetched++;
    throw new Error('no fetch');
  };
  try {
    const web = { name: 'web.json', doc: { blocks: [link('Site', 'https://example.com/page'), link('Image', './chart.png')] } };
    const reply = (await call({ docs: [...docs, web] })).structuredContent;
    assert.equal(reply.summary.dead_links, 1, 'web addresses and other files are not judged');
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(fetched, 0);
});

test('a bad name, a repeated name, a doc that is not a doc or no docs is InvalidParams naming it', async () => {
  const invalid = (pattern) => (e) => (assert.equal(e.code, ErrorCode.InvalidParams, e.message), assert.match(e.message, pattern), true);
  await assert.rejects(call({ docs: [{ name: '../up.json', doc: [] }] }), invalid(/docs\[0\]\.name "\.\.\/up\.json"/));
  await assert.rejects(call({ docs: [docs[0], docs[0]] }), invalid(/docs\[1\]\.name "home\.json" is already/));
  await assert.rejects(call({ docs: [{ name: 'a.json', doc: 'text' }] }), invalid(/docs\[0\]\.doc must be/));
  await assert.rejects(call({ docs: [] }), invalid(/1 to 200/));
});
