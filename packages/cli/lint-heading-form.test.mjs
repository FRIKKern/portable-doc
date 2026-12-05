// SPDX-License-Identifier: Apache-2.0
// lint's heading-form: sibling headings (one level under one parent) that mix imperative, gerund and other forms,
// named against lint.headingForm (imperative, gerund, or consistent for the group's majority); other headings and
// reference or glossary docs left alone; off until lint.headingForm, not fixable, and the same rows from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { headingFormOf } from './lint-heading-form.js';

const heading = (level, words) => ({ type: 'heading', level, content: [{ type: 'text', value: words }] });
const para = (words) => ({ type: 'paragraph', content: [{ type: 'text', value: words }] });
const section = (level, words) => [heading(level, words), para('The harbour office posts the tide tables each morning.')];
const ours = (problems) => problems.filter((p) => p.rule === 'heading-form');
const row = ({ rule, path, message }) => ({ rule, path, message });
const MIXED = [...section(2, 'Install the CLI'), ...section(2, 'Configuring'), ...section(2, 'Run a check')];

/** The CLI's `lint --json` heading-form problems for `doc`, with `config` as its portable-doc.json, in a temp git root. */
async function cli(doc, config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'heading-form-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify(Array.isArray(doc) ? { blocks: doc } : doc));
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', 'doc.json', '--json'], io);
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  assert.ok(r.status < 2, r.stderr);
  return ours(JSON.parse(r.stdout));
}

const mcp = async (blocks, config) => ours((await callTool({}, 'lint', { doc: { blocks }, ...(config ? { config } : {}) })).structuredContent.problems);
const form = (headingForm) => ({ lint: { headingForm } });

test('each heading reads as imperative, gerund or other by its first word', () => {
  for (const text of ['Install the CLI', 'Run a check', 'Configure it', 'Set up tokens', 'Release a version', 'Bring your own key']) assert.equal(headingFormOf(text), 'imperative', text);
  for (const text of ['Configuring', 'Installing the CLI', 'Troubleshooting', 'Getting started']) assert.equal(headingFormOf(text), 'gerund', text);
  for (const text of ['Overview', 'Usage of tokens', 'Configuration', 'Release notes', 'Index', 'Something else', 'String values', '`npm` setup', '']) assert.equal(headingFormOf(text), 'other', text);
});

test('under consistent, "Configuring" beside "Install the CLI" and "Run a check" is named; not fixable', async () => {
  const problems = await cli(MIXED, form('consistent'));
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/2']);
  assert.match(problems[0].message, /^the h2 heading "Configuring" opens with a gerund, but its sibling headings mostly open with an imperative; write it in that form, as "Install the CLI" does$/);
  assert.equal(LINT_FIXABLE.has('heading-form'), false);
});

test('form gerund names the two imperatives, form imperative the gerund; "Overview" is other and never named', async () => {
  const blocks = [...section(2, 'Overview'), ...MIXED];
  const gerund = await cli(blocks, form('gerund'));
  assert.deepEqual(gerund.map((p) => p.path), ['/blocks/2', '/blocks/6']);
  assert.match(gerund[0].message, /^the h2 heading "Install the CLI" opens with an imperative, but the team's headings open with a gerund \(lint\.headingForm\); write it in that form, as "Configuring" does$/);
  assert.deepEqual((await cli(blocks, form('imperative'))).map((p) => p.path), ['/blocks/4']);
  assert.deepEqual(await cli([...section(2, 'Overview'), ...section(2, 'Usage of tokens'), ...section(2, 'Install the CLI')], form('consistent')), []);
});

test('only siblings count: one level under one parent, and a lone heading is left alone', () => {
  const blocks = [heading(2, 'Install'), ...section(3, 'Downloading'), ...section(3, 'Unpacking'), heading(2, 'Configure'), ...section(3, 'Set a token'), ...section(3, 'Pick a region')];
  assert.deepEqual(ours(lint(blocks, String, { headingForm: 'consistent' })), []);
  assert.deepEqual(ours(lint(blocks, String, { headingForm: 'gerund' })).map((p) => p.path), ['/blocks/0', '/blocks/5', '/blocks/6', '/blocks/8']);
  assert.deepEqual(ours(lint(section(2, 'Installing'), String, { headingForm: 'imperative' })), []);
});

test('a reference or glossary doc and a doc not in English are left alone', async () => {
  for (const meta of [{ kind: 'reference' }, { kind: 'glossary' }, { lang: 'nb' }]) assert.deepEqual(await cli({ meta, blocks: MIXED }, form('consistent')), [], JSON.stringify(meta));
  assert.equal((await cli({ meta: { lang: 'en-GB' }, blocks: MIXED }, form('consistent'))).length, 1);
});

test('off by default; lint.severity off silences it; a wrong form is refused', async () => {
  assert.deepEqual(await cli(MIXED), []);
  assert.deepEqual(ours(lint(MIXED)), []);
  assert.deepEqual(await mcp(MIXED), []);
  assert.deepEqual(await cli(MIXED, { lint: { headingForm: 'consistent', severity: { 'heading-form': 'off' } } }), []);
  const e = await callTool({}, 'lint', { doc: { blocks: [] }, config: form('passive') }).then(() => null, (err) => err);
  assert.match(e?.message ?? '', /"lint\.headingForm" must be "imperative", "gerund" or "consistent"/);
});

test('MCP lint gives the CLI\'s rows', async () => {
  for (const f of ['consistent', 'gerund', 'imperative']) {
    const fromCli = await cli(MIXED, form(f));
    assert.ok(fromCli.length, f);
    assert.deepEqual((await mcp(MIXED, form(f))).map(row), fromCli.map(row), f);
  }
});
