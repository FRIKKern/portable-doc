// SPDX-License-Identifier: Apache-2.0
// MCP lint on a list of { name, doc } gives each doc's problems under its name and a summary by rule,
// the problems equal to what portable-doc lint --json prints for the same docs as files in a folder;
// fix: true fixes each doc as lint does one. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const heading = (level, value) => ({ type: 'heading', level, content: text(value) });
const para = (value) => ({ type: 'paragraph', content: text(value) });
const docs = [
  { name: 'tides.json', doc: { title: 'Tides', blocks: [heading(2, 'High water'), heading(4, 'Spring tides'), { type: 'paragraph', content: [] }] } },
  { name: 'guide/fuel.json', doc: [heading(2, 'Fuel'), { type: 'image', src: '/img/dock.jpg' }, para('Send an e-mail to the the office.')] },
  { name: 'berths.json', doc: { title: 'Berths', blocks: [heading(2, 'Visitors'), { type: 'paragraph', content: [{ type: 'text', value: 'Book online', marks: [{ type: 'link', href: 'http://example.com/berths' }] }] }] } },
];
const clean = { name: 'clean.json', doc: { blocks: [heading(2, 'Harbour'), para('High water at noon.')] } };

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

const lint = async (args) => {
  const reply = await callTool({}, 'lint', args);
  assert.equal(reply.isError, undefined, reply.content[0].text);
  return reply.structuredContent;
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('three docs give each doc its problems, sorted by name, and a summary by rule, as lint --json does for the folder', async () => {
  const out = await lint({ docs });
  assert.deepEqual(out.docs.map((d) => d.name), ['berths.json', 'guide/fuel.json', 'tides.json']);
  const run = await cli(['lint', tmp, '--json', '--no-config']);
  assert.equal(run.status, 1);
  const printed = JSON.parse(run.stdout);
  assert.deepEqual(printed.map((d) => path.relative(tmp, d.file).split(path.sep).join('/')), out.docs.map((d) => d.name));
  assert.deepEqual(out.docs.map((d) => d.problems.map(({ severity, uri, ...p }) => p)), printed.map((d) => d.problems));
  assert.deepEqual(out.docs.map((d) => d.problems.map((p) => p.rule)), [['insecure-link'], ['image-alt', 'repeated-word'], ['heading-jump', 'empty-paragraph']]);
  assert.deepEqual(out.summary, { by_rule: { 'heading-jump': 1, 'image-alt': 1, 'empty-paragraph': 1, 'repeated-word': 1, 'insecure-link': 1 }, docs_with_problems: 3 });
  // One doc's row is what lint gives that doc alone.
  assert.deepEqual(out.docs[2].problems, (await lint({ doc: docs[0].doc })).problems);
});

test('ignore, terms and config apply to every doc, as the same flags and portable-doc.json do for the folder', async () => {
  const run = await cli(['lint', tmp, '--json', '--no-config', '--ignore', 'image-alt,insecure-link']);
  const out = await lint({ docs, ignore: ['image-alt', 'insecure-link'] });
  assert.deepEqual(out.docs.map((d) => d.problems.map(({ severity, uri, ...p }) => p)), JSON.parse(run.stdout).map((d) => d.problems));
  assert.deepEqual(out.summary, { by_rule: { 'heading-jump': 1, 'empty-paragraph': 1, 'repeated-word': 1 }, docs_with_problems: 2 });
  const terms = await lint({ docs, config: { lint: { only: ['terms'], terms: { 'e-mail': 'email' } } } });
  assert.deepEqual(terms.docs.map((d) => d.problems.length), [0, 1, 0]);
  assert.deepEqual(terms.summary, { by_rule: { terms: 1 }, docs_with_problems: 1 });
  const none = await lint({ docs: [clean] });
  assert.deepEqual(none, { docs: [{ name: 'clean.json', problems: [] }], summary: { by_rule: {}, docs_with_problems: 0 } });
});

test('fix: true fixes each doc as lint fixes it alone, and the summary counts what is left', async () => {
  const out = await lint({ docs, fix: true, terms: { 'e-mail': 'email' } });
  for (const [i, name] of ['tides.json', 'guide/fuel.json', 'berths.json'].entries()) {
    const row = out.docs.find((d) => d.name === name);
    const { name: _, ...rest } = row;
    assert.deepEqual(rest, await lint({ doc: docs[i].doc, fix: true, terms: { 'e-mail': 'email' } }), name);
    assert.equal(row.valid, true);
  }
  const tides = out.docs.find((d) => d.name === 'tides.json');
  assert.deepEqual(tides.fixed.map((f) => f.rule), ['heading-jump', 'empty-paragraph']);
  assert.deepEqual(tides.doc.blocks, [heading(2, 'High water'), heading(3, 'Spring tides')]);
  const fuel = out.docs.find((d) => d.name === 'guide/fuel.json');
  assert.equal(fuel.doc[2].content.map((t) => t.value).join(''), 'Send an email to the office.');
  assert.deepEqual(out.summary, { by_rule: { 'image-alt': 1, 'insecure-link': 1 }, docs_with_problems: 2 });
});

test('doc and docs together, neither, or a bad entry is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'lint', { doc: docs[0].doc, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(callTool({}, 'lint', {}), invalid(/lint needs doc, or docs/));
  await assert.rejects(callTool({}, 'lint', { docs: [] }), invalid(/1 to 200/));
  await assert.rejects(callTool({}, 'lint', { docs: [docs[0], docs[0]] }), invalid(/already the name/));
  await assert.rejects(callTool({}, 'lint', { docs: [{ name: '../up.json', doc: docs[0].doc }] }), invalid(/relative file name/));
  await assert.rejects(callTool({}, 'lint', { docs: [{ name: 'a.json', doc: 'a doc' }] }), invalid(/docs\[0\]\.doc/));
  await assert.rejects(callTool({}, 'lint', { docs, max_words: 5 }), invalid(/max_words/));
});
