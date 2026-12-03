// SPDX-License-Identifier: Apache-2.0
// MCP lint on a list of { name, doc } gives each doc's problems under its name and a summary by rule, the rows
// portable-doc lint <folder> --json prints for the same docs as files; fix: true fixes each. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const para = (value) => ({ type: 'paragraph', content: value === '' ? [] : [{ type: 'text', value }] });
const docs = [
  { name: 'tides.json', doc: { title: 'Tide tables', blocks: [heading(1, 'High water'), heading(3, 'Spring tides'), para('Send an e-mail to the harbour office.')] } },
  { name: 'guide/fuel.json', doc: [heading(2, 'Opening hours'), para(''), para('The dock opens at six.')] },
  { name: 'berths.json', doc: { title: 'Berths', blocks: [heading(1, 'Visitors'), para('Raft up to the the boat inside.'), { type: 'image', src: 'https://example.com/berths.png', alt: '' }] } },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lint-sets-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
for (const d of docs) {
  fs.mkdirSync(path.dirname(path.join(tmp, d.name)), { recursive: true });
  fs.writeFileSync(path.join(tmp, d.name), JSON.stringify(d.doc));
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

const lint = async (args) => (await callTool({}, 'lint', args)).structuredContent;

test('three docs give per-doc rows and a summary equal to portable-doc lint <folder> --json on the same files', async () => {
  const got = await lint({ docs });
  const { stdout, status } = await cli(['lint', tmp, '--json', '--no-config']);
  assert.equal(status, 1);
  const rows = JSON.parse(stdout).map(({ file, problems }) => ({ name: path.relative(tmp, file).split(path.sep).join('/'), problems }));
  assert.deepEqual(got.docs, rows);
  assert.deepEqual(got.docs.map((d) => d.name), ['berths.json', 'guide/fuel.json', 'tides.json']);
  for (const d of docs) assert.ok(got.docs.find((r) => r.name === d.name).problems.length > 0, d.name);
  const counts = {};
  for (const r of rows) for (const p of r.problems) counts[p.rule] = (counts[p.rule] ?? 0) + 1;
  assert.deepEqual(got.summary, { by_rule: counts, docs_with_problems: 3 });
  assert.ok(Object.keys(got.summary.by_rule).includes('heading-jump'));
});

test('each doc row is what lint gives that doc alone, with ignore, only, terms and config applying to all', async () => {
  for (const extra of [{}, { ignore: ['heading-jump'] }, { only: ['empty-paragraph', 'image-alt'] }, { terms: { 'e-mail': 'email' } }, { config: { lint: { ignore: ['repeated-word'] } } }]) {
    const got = await lint({ docs, ...extra });
    for (const d of docs) assert.deepEqual(got.docs.find((r) => r.name === d.name).problems, (await lint({ doc: d.doc, ...extra })).problems, `${d.name} ${JSON.stringify(extra)}`);
  }
  const only = await lint({ docs, only: ['image-alt'] });
  assert.deepEqual(only.summary, { by_rule: { 'image-alt': 1 }, docs_with_problems: 1 });
});

test('fix: true fixes each doc as fix does for one, and the summary counts what is left', async () => {
  const got = await lint({ docs, fix: true, terms: { 'e-mail': 'email' } });
  for (const d of docs) {
    const row = got.docs.find((r) => r.name === d.name);
    const { name, ...rest } = row;
    assert.deepEqual(rest, await lint({ doc: d.doc, fix: true, terms: { 'e-mail': 'email' } }), name);
    assert.equal(row.valid, true);
    assert.ok(row.fixed.length > 0, name);
  }
  assert.deepEqual(got.summary, { by_rule: { 'image-alt': 1 }, docs_with_problems: 1 });
});

test('doc and docs together, neither, a bad name, a name given twice or a doc that is not a doc is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'lint', { doc: docs[0].doc, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(callTool({}, 'lint', {}), invalid(/lint needs doc, or docs/));
  await assert.rejects(callTool({}, 'lint', { docs: [] }), invalid(/1 to 200/));
  await assert.rejects(callTool({}, 'lint', { docs: [{ name: '../up.json', doc: [] }] }), invalid(/relative \.json path/));
  await assert.rejects(callTool({}, 'lint', { docs: [docs[0], docs[0]] }), invalid(/already the name of an earlier doc/));
  await assert.rejects(callTool({}, 'lint', { docs: [{ name: 'a.json', doc: 'harbour' }] }), invalid(/docs\[0\]\.doc must be/));
  await assert.rejects(callTool({}, 'lint', { docs, only: ['nope'] }), invalid(/unknown rule/));
});
