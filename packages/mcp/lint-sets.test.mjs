// SPDX-License-Identifier: Apache-2.0
// MCP lint on a list of { name, doc } gives each doc's problems under its name, as portable-doc lint <folder> --json
// prints them for the same docs as files, and a count by rule; fix: true fixes each as lint --fix --write does. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const words = (value) => [{ type: 'text', value }];
const heading = (level, value) => ({ type: 'heading', level, content: words(value) });
const para = (value) => ({ type: 'paragraph', content: words(value) });
const docs = [
  { name: 'tides.json', doc: { title: 'Tides', blocks: [heading(1, 'Tides'), heading(3, 'Spring tides'), para('Read the the tables first.')] } },
  { name: 'guide/fuel.json', doc: [heading(2, 'Fuel'), { type: 'paragraph', content: [] }, { type: 'paragraph', content: [{ type: 'text', value: 'click here', marks: [{ type: 'link', href: 'https://example.com/fuel' }] }] }] },
  { name: 'berths.json', doc: { title: 'Berths', blocks: [heading(1, 'Berths'), para('Send an e-mail to the harbour office.'), heading(4, 'Rafting up')] } },
  { name: 'notes/clean.json', doc: [para('All clear at the dock.')] },
];
const NAMES = ['berths.json', 'guide/fuel.json', 'notes/clean.json', 'tides.json'];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lint-sets-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
/** A fresh folder holding the docs as files under their names. */
function folder(label) {
  const dir = path.join(tmp, label);
  for (const d of docs) {
    fs.mkdirSync(path.dirname(path.join(dir, d.name)), { recursive: true });
    fs.writeFileSync(path.join(dir, d.name), JSON.stringify(d.doc));
  }
  return dir;
}
const files = folder('files');

async function cli(args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: true };
  const status = await main(args, io);
  return { stdout, status };
}

/** lint <folder> --json's rows as [name, problems], the file named relative to the folder. */
async function cliRows(dir, flags = []) {
  const run = await cli(['lint', dir, '--json', '--no-config', ...flags]);
  assert.ok(run.status === 0 || run.status === 1, run.stdout);
  return JSON.parse(run.stdout).map((d) => [path.relative(dir, d.file).split(path.sep).join('/'), d.problems]);
}

const lintSet = async (args) => {
  const reply = await callTool({}, 'lint', args);
  assert.equal(reply.isError, undefined, reply.content[0].text);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  return reply.structuredContent;
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('docs gives each doc its problems, sorted by name, equal to lint <folder> --json on the same files, and a summary by rule', async () => {
  const out = await lintSet({ docs });
  assert.deepEqual(out.docs.map((d) => d.name), NAMES);
  const rows = await cliRows(files);
  assert.deepEqual(out.docs.map((d) => [d.name, d.problems]), rows);
  assert.deepEqual(out.docs.map((d) => d.problems.map((p) => p.rule)), [['heading-jump'], ['empty-paragraph', 'link-vague'], [], ['heading-jump', 'repeated-word']]);
  const counted = {};
  for (const [, problems] of rows) for (const p of problems) counted[p.rule] = (counted[p.rule] ?? 0) + 1;
  assert.deepEqual(out.summary, { by_rule: counted, docs_with_problems: rows.filter(([, problems]) => problems.length).length });
  assert.deepEqual(out.summary, { by_rule: { 'heading-jump': 2, 'empty-paragraph': 1, 'link-vague': 1, 'repeated-word': 1 }, docs_with_problems: 3 });
});

test('only, ignore, max_words and config apply to every doc, as the flags and the one-doc call do', async () => {
  const only = await lintSet({ docs, only: ['heading-jump'] });
  assert.deepEqual(only.docs.map((d) => [d.name, d.problems]), await cliRows(files, ['--only', 'heading-jump']));
  assert.deepEqual(only.summary, { by_rule: { 'heading-jump': 2 }, docs_with_problems: 2 });
  const ignore = await lintSet({ docs, ignore: ['heading-jump', 'link-vague'], max_words: 20 });
  assert.deepEqual(ignore.docs.map((d) => [d.name, d.problems]), await cliRows(files, ['--ignore', 'heading-jump,link-vague', '--max-words', '20']));
  const config = { lint: { terms: { 'e-mail': 'email' }, ignore: ['empty-paragraph'] } };
  const out = await lintSet({ docs, config });
  for (const row of out.docs) {
    const one = docs.find((d) => d.name === row.name).doc;
    assert.deepEqual(row.problems, (await lintSet({ doc: one, config })).problems, row.name);
  }
  assert.deepEqual(out.summary.by_rule, { 'heading-jump': 2, 'link-vague': 1, 'repeated-word': 1, terms: 1 });
});

test('fix: true fixes each doc as lint --fix --write does to the files, and the summary counts what is left', async () => {
  const out = await lintSet({ docs, fix: true });
  const dir = folder('fixed');
  const run = await cli(['lint', dir, '--fix', '--write', '--no-config']);
  assert.equal(run.status, 1, run.stdout);
  for (const row of out.docs) {
    assert.equal(row.valid, true, row.name);
    assert.deepEqual(row.doc, JSON.parse(fs.readFileSync(path.join(dir, row.name), 'utf8')), row.name);
    const one = docs.find((d) => d.name === row.name).doc;
    const { name, ...rest } = row;
    assert.deepEqual(rest, await lintSet({ doc: one, fix: true }), name);
  }
  assert.deepEqual(out.docs.map((d) => d.fixed.map((f) => f.rule)), [['heading-jump'], ['empty-paragraph'], [], ['heading-jump', 'repeated-word']]);
  assert.deepEqual(out.summary, { by_rule: { 'link-vague': 1 }, docs_with_problems: 1 });
  // The docs sent are left as they were.
  assert.equal(docs[0].doc.blocks[1].level, 3);
});

test('doc and docs together, neither, a bad entry or a bad option is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'lint', { doc: docs[0].doc, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(callTool({}, 'lint', {}), invalid(/lint needs doc, or docs/));
  await assert.rejects(callTool({}, 'lint', { docs: [] }), invalid(/1 to 200/));
  await assert.rejects(callTool({}, 'lint', { docs: [docs[0], docs[0]] }), invalid(/already the name/));
  await assert.rejects(callTool({}, 'lint', { docs: [{ name: '../up.json', doc: docs[0].doc }] }), invalid(/relative file name/));
  await assert.rejects(callTool({}, 'lint', { docs: [docs[0], { name: 'b.json', doc: 'a doc' }] }), invalid(/docs\[1\]\.doc/));
  await assert.rejects(callTool({}, 'lint', { docs, ignore: ['heading-jumps'] }), invalid(/unknown rule "heading-jumps"/));
  await assert.rejects(callTool({}, 'lint', { docs, only: ['heading-jump'], ignore: ['bare-url'] }), invalid(/only or ignore, not both/));
  await assert.rejects(callTool({}, 'lint', { docs, config: { lint: { nope: 1 } } }), (e) => e.code === ErrorCode.InvalidParams);
});
