// SPDX-License-Identifier: Apache-2.0
// code-language: a code block or code tab with no language (or a plain-text name off the plain list);
// heading-punctuation: a heading ending in . : ; or , but not an ellipsis, ? or ! or a listed abbreviation.
// lint --fix takes the mark off, marks on the words kept; portable-doc.json severities silence each;
// MCP lint gives what the CLI gives.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixHeadingPunctuation } from './lint-code-heading.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const heading = (...content) => ({ type: 'heading', level: 2, content });
const doc = () => ({
  blocks: [
    { type: 'code', value: 'npm install portable-doc' },
    { type: 'code', lang: 'text', value: 'Tide tables are printed yearly.' },
    heading(text('Setup', ['strong']), text(':')),
    heading(text('What next?')),
    heading(text('Boats, nets, etc.')),
  ],
});
const ours = (problems) => problems.filter((p) => p.rule === 'code-language' || p.rule === 'heading-punctuation');

/** The CLI's reply to `args`, run in a temp git root holding doc.json and `config` (null: none) as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-heading-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '', dir };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
    fs.rmSync(dir, { recursive: true });
  }
  return r;
}

test('the bare code block and the heading "Setup:" are flagged; text code, "What next?" and "etc." are not', async () => {
  const r = await cli(null, ['lint', 'doc.json', '--json']);
  assert.equal(r.status, 1, r.stderr);
  const problems = JSON.parse(r.stdout);
  assert.deepEqual(problems.map((p) => [p.rule, p.path]), [['code-language', '/blocks/0'], ['heading-punctuation', '/blocks/2']]);
  assert.match(problems[0].message, /^the code block has no language, so it is shown unhighlighted; name its language, such as bash or json, or text for plain text$/);
  assert.match(problems[1].message, /^the heading "Setup:" ends in ":", so it reads as a sentence in contents and anchors; write "Setup"$/);
  assert.deepEqual(ours(lint(doc().blocks)), problems);
});

test('lint --fix gives "Setup" with its bold kept and leaves the code block to the writer', async () => {
  const r = await cli(null, ['lint', 'doc.json', '--fix']);
  assert.match(r.stderr, /doc\.json: fixed heading-punctuation at \/blocks\/2: Setup: -> Setup\n/);
  assert.match(r.stderr, /code-language at \/blocks\/0/);
  const fixed = JSON.parse(r.stdout).blocks;
  assert.equal(fixed[2].content.map((n) => n.value).join(''), 'Setup');
  assert.deepEqual(fixed[2].content[0], text('Setup', ['strong']));
  assert.deepEqual(fixed.slice(3), doc().blocks.slice(3));
  assert.deepEqual(fixed[0], doc().blocks[0]);
});

test('severities off in portable-doc.json silence each rule', async () => {
  const code = JSON.parse((await cli({ lint: { severity: { 'code-language': 'off' } } }, ['lint', 'doc.json', '--json'])).stdout);
  assert.deepEqual(code.map((p) => p.rule), ['heading-punctuation']);
  const heads = JSON.parse((await cli({ lint: { severity: { 'heading-punctuation': 'off' } } }, ['lint', 'doc.json', '--json'])).stdout);
  assert.deepEqual(heads.map((p) => p.rule), ['code-language']);
  const both = await cli({ lint: { severity: { 'code-language': 'off', 'heading-punctuation': 'off' } } }, ['lint', 'doc.json', '--json']);
  assert.equal(both.status, 0, both.stderr);
});

test('MCP lint gives what the CLI gives, and fix takes the colon off', async () => {
  const { problems } = (await callTool({}, 'lint', { doc: doc() })).structuredContent;
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), JSON.parse((await cli(null, ['lint', 'doc.json', '--json'])).stdout));
  const reply = (await callTool({}, 'lint', { doc: doc(), fix: true })).structuredContent;
  assert.deepEqual(reply.fixed, [{ rule: 'heading-punctuation', path: '/blocks/2', before: 'Setup:', after: 'Setup' }]);
  assert.deepEqual(reply.problems.map((p) => p.rule), ['code-language']);
});

test('code tabs, plain-text names off the list, an ellipsis and every mark: what each rule takes', () => {
  const blocks = [
    { type: 'code-tabs', tabs: [{ label: 'npm', value: 'npm i' }, { label: 'pnpm', language: 'bash', value: 'pnpm i' }] },
    { type: 'code', lang: 'txt', value: 'x' },
    { type: 'code', language: 'json', value: '{}' },
    { type: 'heading', level: 2, text: 'And so on...' },
    { type: 'heading', level: 2, text: 'Stop!' },
    { type: 'heading', level: 2, text: 'Notes; ' },
    { type: 'heading', level: 2, text: 'Plan.' },
    { type: 'heading', level: 2, text: 'Nets,' },
    { type: 'heading', level: 2, text: 'Acme Inc.' },
  ];
  assert.deepEqual(ours(lint(blocks)).map((p) => [p.rule, p.path]), [
    ['code-language', '/blocks/0'],
    ['code-language', '/blocks/1'],
    ['heading-punctuation', '/blocks/5'],
    ['heading-punctuation', '/blocks/6'],
    ['heading-punctuation', '/blocks/7'],
  ]);
  assert.match(ours(lint(blocks))[0].message, /^the code tab "npm" has no language/);
  // txt passes once it is on the plain list; an empty list flags text too.
  assert.deepEqual(ours(lint(blocks, String, { plainLanguages: ['text', 'txt'] })).filter((p) => p.rule === 'code-language').length, 1);
  assert.equal(ours(lint([{ type: 'code', lang: 'text', value: 'x' }], String, { plainLanguages: [] })).length, 1);
  // Inc. is not an abbreviation once the list leaves it out.
  assert.equal(ours(lint([blocks[8]], String, { headingAbbreviations: [] })).length, 1);
  const fixes = fixHeadingPunctuation(blocks);
  assert.deepEqual(fixes.map((f) => f.message), ['Notes; -> Notes', 'Plan. -> Plan', 'Nets, -> Nets']);
  assert.deepEqual(blocks.slice(5, 8).map((b) => b.text), ['Notes ', 'Plan', 'Nets']);
  assert.deepEqual(fixHeadingPunctuation(blocks), []);
});
