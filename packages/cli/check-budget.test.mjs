// SPDX-License-Identifier: Apache-2.0
// check's budget: portable-doc.json's budget fails a doc or a top-level section over its word or
// reading-time limit, naming the count and the limit, counted as stats and stats --sections count;
// a paths folder has its own limits, --skip budget leaves it out, and MCP check with the same
// budget gives the same rows. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

// Each call runs the CLI from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const text = (value) => [{ type: 'text', value }];
// Ten words a sentence and ten sentences a paragraph: 100 words, under every lint limit.
const SENTENCE = 'Boats leave the quiet harbour at noon when tides rise.';
const paragraph = { type: 'paragraph', content: text(Array.from({ length: 10 }, () => SENTENCE).join(' ')) };
const section = (heading, paragraphs) => [{ type: 'heading', level: 2, content: text(heading) }, ...Array.from({ length: paragraphs }, () => paragraph)];

// 4008 words: eight sections of a one-word heading and 500 words, each under 800.
const NAMES = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel'];
const long = { title: 'Harbour guide', blocks: NAMES.flatMap((name) => section(name, 5)) };
// 1102 words: an overview of 101, then a Setup section of 1001 at /blocks/2.
const wide = { title: 'Harbour setup', blocks: [...section('Overview', 1), ...section('Setup', 10)] };

const BUDGET = { docWords: 3000, sectionWords: 800 };

/** A temp git root holding `files` (name to JSON value) and a portable-doc.json of `config`. */
function repo(files, config) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-budget-')));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return dir;
}

const files = { 'content/long.json': long, 'content/wide.json': wide, 'reference/long.json': long };
const DOC_LINE = path.join('content', 'long.json') + ': budget doc-words at (root): the doc has 4008 words, over the budget of 3000 (docWords)';
const SECTION_LINE = path.join('content', 'wide.json') + ': budget section-words at /blocks/2: the section "Setup" has 1001 words, over the budget of 800 (sectionWords)';

test('a 4008-word doc and a 1001-word section fail check with two budget problems naming the numbers', async () => {
  const dir = repo(files, { budget: BUDGET });
  const r = await call(dir, ['check', 'content']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stdout, `${DOC_LINE}\n${SECTION_LINE}\nvalidate: 0 problems\nlint: 0 problems\nlinks: 0 problems\nbudget: 2 problems\n`);
  // The counts are stats' and stats --sections' own.
  const stats = JSON.parse((await call(dir, ['stats', 'content', '--sections', '--json'])).stdout);
  assert.deepEqual(stats.docs.map((d) => d.words), [4008, 1102]);
  assert.deepEqual(stats.docs[1].sections.map((s) => [s.heading, s.path, s.words]), [['Overview', '/blocks/0', 101], ['Setup', '/blocks/2', 1001]]);
  fs.rmSync(dir, { recursive: true });
});

test('a paths folder has its own limits, the deeper folder winning, and minutes count as stats counts them', async () => {
  const dir = repo({ ...files, 'reference/deep/long.json': long }, { budget: { ...BUDGET, docMinutes: 10, paths: { 'reference/': { docWords: 10000 }, './reference/deep': { docWords: 3500 } } } });
  const r = await call(dir, ['check', 'content', 'reference', '--json']);
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout).filter((p) => p.check === 'budget').map((p) => `${p.file} ${p.rule} ${p.path || '(root)'}: ${p.message}`);
  // 4008 words at 230 a minute is 18 minutes. reference/long.json is under its folder's 10000 words, reference/deep/long.json
  // over its deeper folder's 3500, and neither is under the budget's 10 minutes, which no folder sets.
  assert.deepEqual(rows, [
    `${path.join('content', 'long.json')} doc-words (root): the doc has 4008 words, over the budget of 3000 (docWords)`,
    `${path.join('content', 'long.json')} doc-minutes (root): the doc takes 18 min to read, over the budget of 10 (docMinutes)`,
    `${path.join('content', 'wide.json')} section-words /blocks/2: the section "Setup" has 1001 words, over the budget of 800 (sectionWords)`,
    `${path.join('reference', 'deep', 'long.json')} doc-words (root): the doc has 4008 words, over the budget of 3500 (docWords)`,
    `${path.join('reference', 'deep', 'long.json')} doc-minutes (root): the doc takes 18 min to read, over the budget of 10 (docMinutes)`,
    `${path.join('reference', 'long.json')} doc-minutes (root): the doc takes 18 min to read, over the budget of 10 (docMinutes)`,
  ]);
  fs.rmSync(dir, { recursive: true });
  const loose = repo(files, { budget: { ...BUDGET, paths: { 'reference/': { docWords: 10000 } } } });
  const passed = await call(loose, ['check', 'reference']);
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  assert.equal(passed.stdout, 'validate: 0 problems\nlint: 0 problems\nlinks: 0 problems\nbudget: 0 problems\n');
  fs.rmSync(loose, { recursive: true });
});

test('--skip budget and --no-config pass, and without a budget the check prints no count', async () => {
  const dir = repo(files, { budget: BUDGET });
  for (const args of [['--skip', 'budget'], ['--no-config']]) {
    const r = await call(dir, ['check', 'content', ...args]);
    assert.equal(r.status, 0, `${args}: ${r.stdout}${r.stderr}`);
    assert.equal(r.stdout, 'validate: 0 problems\nlint: 0 problems\nlinks: 0 problems\n');
  }
  fs.rmSync(dir, { recursive: true });
});

test('--sarif and --github carry the budget rows with their own rule ids', async () => {
  const dir = repo(files, { budget: BUDGET });
  const sarif = JSON.parse((await call(dir, ['check', 'content', '--sarif'])).stdout);
  const run = sarif.runs[0];
  assert.deepEqual(run.results.map((x) => x.ruleId), ['budget/doc-words', 'budget/section-words']);
  for (const id of ['budget/doc-words', 'budget/doc-minutes', 'budget/section-words', 'budget/section-minutes']) assert.ok(run.tool.driver.rules.some((x) => x.id === id), id);
  assert.match(run.results[1].message.text, /1001 words, over the budget of 800/);
  const github = (await call(dir, ['check', 'content', '--github'])).stdout;
  assert.match(github, /title=budget doc-words::\(root\): the doc has 4008 words/);
  assert.match(github, /budget: 2 problems\n$/);
  fs.rmSync(dir, { recursive: true });
});

test('MCP check with the same budget gives the same rows', async () => {
  const dir = repo(files, { budget: BUDGET });
  const cli = JSON.parse((await call(dir, ['check', 'content', '--json'])).stdout);
  fs.rmSync(dir, { recursive: true });
  for (const [doc, name] of [[long, 'long.json'], [wide, 'wide.json']]) {
    const reply = (await callTool({}, 'check', { doc, budget: BUDGET })).structuredContent;
    assert.equal(reply.ok, false);
    assert.deepEqual(reply.counts, { validate: 0, lint: 0, links: 0, budget: 1 });
    // MCP gives each row its severity; budget rows are errors.
    assert.deepEqual(reply.problems, cli.filter((p) => p.file.endsWith(name)).map(({ file, ...p }) => ({ ...p, severity: 'error' })));
  }
  const fine = (await callTool({}, 'check', { doc: wide, budget: { sectionWords: 2000 } })).structuredContent;
  assert.equal(fine.ok, true);
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(callTool({}, 'check', { doc: wide, budget: { pageWords: 1 } }), invalid(/pageWords/));
  await assert.rejects(callTool({}, 'check', { doc: wide, budget: BUDGET, skip: ['budget'] }), invalid(/skip budget/));
});

test('an unknown budget key or a wrong value is a config error naming the key', async () => {
  for (const [budget, said] of [
    [{ pageWords: 3000 }, /portable-doc\.json: unknown key "budget\.pageWords"/],
    [{ docWords: 0 }, /portable-doc\.json: "budget\.docWords" must be a whole number from 1/],
    [{ paths: { 'reference/': { docWords: 'many' } } }, /portable-doc\.json: "budget\.paths\.reference\/\.docWords" must be a whole number from 1/],
    [{ paths: { 'reference/': { paths: {} } } }, /portable-doc\.json: unknown key "budget\.paths\.reference\/\.paths"/],
    [[3000], /portable-doc\.json: "budget" must be an object/],
  ]) {
    const dir = repo(files, { budget });
    const r = await call(dir, ['check', 'content']);
    assert.equal(r.status, 2, JSON.stringify(budget));
    assert.match(r.stderr, said);
    fs.rmSync(dir, { recursive: true });
  }
});
