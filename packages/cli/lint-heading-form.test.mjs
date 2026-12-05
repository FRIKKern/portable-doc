// SPDX-License-Identifier: Apache-2.0
// lint's heading-form: with portable-doc.json lint.headingForm (imperative, gerund or consistent), a sibling heading
// opening in another form is named; one opening with neither ("Overview") never is; reference and glossary docs and
// docs not in English are left alone; off by default, not fixable; MCP lint gives the CLI's rows.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { headingForm, headingFormProblems } from './lint-heading-form.js';

const text = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [text(value)] });
const heading = (level, value) => ({ type: 'heading', level, content: [text(value)] });
const BLOCKS = [heading(2, 'Install the CLI'), para('Get it from npm.'), heading(2, 'Configuring'), para('Write a config.'), heading(2, 'Run a check'), para('Point it at a folder.'), heading(2, 'Overview'), para('What it does.')];
const doc = (meta = { lang: 'en' }) => ({ meta, blocks: BLOCKS });
const only = ['--only', 'heading-form'];

/** The CLI's reply to `args`, run in a temp git root holding doc.json (`d`) and `config` (null: none) as portable-doc.json. */
async function cli(config, args, d = doc()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heading-form-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(d));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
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
const rows = async (form, d) => {
  const r = await cli({ lint: { headingForm: form } }, ['lint', 'doc.json', '--json', ...only], d);
  return { status: r.status, rows: JSON.parse(r.stdout || '[]'), stderr: r.stderr };
};
const byPathOf = (blocks) => new Map(blocks.map((b, i) => [`/blocks/${i}`, b]));
const named = (blocks, form, meta) => headingFormProblems(byPathOf(blocks), form, meta).map((p) => p.path);

test('under consistent, "Configuring" among "Install the CLI" and "Run a check" is named; "Overview" is not', async () => {
  const r = await rows('consistent');
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(r.rows.map((p) => [p.path, p.message]), [
    ['/blocks/2', 'the h2 heading "Configuring" opens with a gerund, but most of its sibling headings open with an imperative verb ("Install the CLI"); start it the same way'],
  ]);
});

test('lint.headingForm gerund names the two imperatives; imperative names the gerund; "Overview" never', async () => {
  const gerund = await rows('gerund');
  assert.deepEqual(gerund.rows.map((p) => p.path), ['/blocks/0', '/blocks/4']);
  assert.match(gerund.rows[0].message, /^the h2 heading "Install the CLI" opens with an imperative verb, but the team's headings open with a gerund \(lint\.headingForm gerund\)/);
  assert.deepEqual((await rows('imperative')).rows.map((p) => p.path), ['/blocks/2']);
});

test('the first word sets the form: imperative verbs, -ing words not known nouns, else other', () => {
  for (const [words, form] of [['Install the CLI', 'imperative'], ['1. Run a check', 'imperative'], ['Configuring', 'gerund'], ['Setting up tokens', 'gerund'], ['Overview', 'other'], ['Usage of tokens', 'other'], ['Something else', 'other'], ['Bring your own key', 'imperative'], ['', 'other']]) {
    assert.equal(headingForm(words), form, words);
  }
});

test('siblings are the headings of one level under one parent: h3s under different h2s are apart', () => {
  const blocks = [heading(2, 'Install'), heading(3, 'Download it'), heading(3, 'Unpacking'), heading(3, 'Verify it'), heading(2, 'Configure'), heading(3, 'Setting a key'), heading(3, 'Choosing a folder')];
  assert.deepEqual(named(blocks, 'consistent'), ['/blocks/2']);
  assert.deepEqual(named([heading(2, 'Install it'), heading(2, 'Configuring')], 'consistent'), ['/blocks/1'], 'a tie goes to the first');
});

test('reference and glossary docs and docs not in English are left alone; en-GB is English', async () => {
  for (const kind of ['reference', 'glossary']) assert.deepEqual((await rows('consistent', doc({ lang: 'en', kind }))).rows, [], kind);
  assert.deepEqual(named(BLOCKS, 'consistent', { lang: 'nb' }), []);
  assert.deepEqual(named(BLOCKS, 'consistent', { lang: 'en-GB' }), ['/blocks/2']);
});

test('off by default, a bad value is a usage error, lint.severity applies, and lint --rules says not fixable', async () => {
  const off = await cli(null, ['lint', 'doc.json', '--json', ...only]);
  assert.equal(off.status, 0, off.stderr);
  assert.deepEqual(JSON.parse(off.stdout), []);
  assert.deepEqual(lint(BLOCKS, String, { meta: { lang: 'en' } }).filter((p) => p.rule === 'heading-form'), []);
  const bad = await cli({ lint: { headingForm: 'title' } }, ['lint', 'doc.json']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"lint\.headingForm" must be "imperative", "gerund" or "consistent"/);
  const severity = await cli({ lint: { headingForm: 'consistent', severity: { 'heading-form': 'error' } } }, ['lint', 'doc.json', '--json', ...only]);
  assert.equal(JSON.parse(severity.stdout)[0].severity, 'error');
  const listed = (await cli(null, ['lint', '--rules'])).stdout.split('\n').find((l) => l.startsWith('heading-form '));
  assert.doesNotMatch(listed, /--fix/);
});

test('MCP lint with lint.headingForm in its config gives what the CLI gives', async () => {
  const config = { lint: { headingForm: 'consistent' } };
  const { problems } = (await callTool({}, 'lint', { doc: doc(), config, only: ['heading-form'] })).structuredContent;
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), (await rows('consistent')).rows);
  assert.deepEqual((await callTool({}, 'lint', { doc: doc(), only: ['heading-form'] })).structuredContent.problems, [], 'off with no config');
});
