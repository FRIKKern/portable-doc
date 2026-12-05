// SPDX-License-Identifier: Apache-2.0
// lint's contractions: "don't" where the team writes "do not" (lint.contractions avoid), the reverse (use), or the
// doc's minority form (consistent), off until set; --fix writes the other form, capitals and apostrophe kept, an
// "it's been" named only; quotes, code and headings left alone; the same rows and fix from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...values) => ({ type: 'paragraph', content: values.map((v) => (typeof v === 'string' ? text(v) : v)) });
const style = (contractions) => ({ lint: { contractions } });
const ours = (problems) => problems.filter((p) => p.rule === 'contractions');
const row = ({ rule, path, message }) => ({ rule, path, message });
const fix = (blocks, contractions) => fixDoc(blocks, new Set(), undefined, undefined, false, undefined, { contractions }).fixes;

/** The CLI's `lint --json` (or `lint --fix`) on the doc, with `config` as its portable-doc.json, in a temp git root. */
async function cli(doc, config, args = ['--json']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contractions-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify(doc));
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', 'doc.json', ...args], io);
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  assert.ok(r.status < 2, r.stderr);
  return r;
}
const problemsOf = async (doc, config) => ours(JSON.parse((await cli(doc, config)).stdout));
const mcp = async (doc, config) => ours((await callTool({}, 'lint', { doc, ...(config ? { config } : {}) })).structuredContent.problems);

test('under avoid, "Don\'t run" is named and lint --fix writes "Do not run"; a second fix finds nothing', async () => {
  const doc = { blocks: [para("Don't run the import twice.")] };
  const problems = await problemsOf(doc, style('avoid'));
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0']);
  assert.equal(problems[0].message, '"Don\'t" where lint.contractions avoid; write "Do not"');
  assert.ok(LINT_FIXABLE.has('contractions'));
  const fixed = await cli(doc, style('avoid'), ['--fix', '--only', 'contractions']);
  assert.match(fixed.stderr, /fixed contractions at \/blocks\/0: Don't -> Do not/);
  assert.deepEqual(JSON.parse(fixed.stdout).blocks, [para('Do not run the import twice.')]);
  assert.deepEqual(fix(JSON.parse(fixed.stdout).blocks, 'avoid'), []);
});

test('under use, "do not", "cannot" and "you will not" become "don\'t", "can\'t" and "you won\'t"; "what it is." and "you have a key" stay', () => {
  const blocks = [para('You do not need it, we cannot stop and you will not see it. I know what it is. You have a key.', text(' Bold do not', ['strong']))];
  assert.deepEqual(ours(lint(blocks, String, { contractions: 'use' })).map((p) => p.message), [
    '"do not" where lint.contractions use; write "don\'t"',
    '"cannot" where lint.contractions use; write "can\'t"',
    '"will not" where lint.contractions use; write "won\'t"',
    '"do not" where lint.contractions use; write "don\'t"',
  ]);
  fix(blocks, 'use');
  assert.deepEqual(blocks, [para("You don't need it, we can't stop and you won't see it. I know what it is. You have a key.", text(" Bold don't", ['strong']))]);
});

test('under consistent the minority form is named with the count, a tie names nothing, and the fix keeps a curly apostrophe and capitals', () => {
  const blocks = [para('Don\u2019t panic. We can\u2019t stop.'), para('Do not go. DO NOT LEAVE.')];
  assert.deepEqual(ours(lint(blocks, String, { contractions: 'consistent' })), []);
  blocks.push(para('It\u2019s ready.'));
  const problems = ours(lint(blocks, String, { contractions: 'consistent' }));
  assert.deepEqual(problems.map((p) => p.message), [
    '"Do not" where the doc mostly writes contractions, 3 to 2; write "Don\u2019t"',
    '"DO NOT" where the doc mostly writes contractions, 3 to 2; write "DON\u2019T"',
  ]);
  fix(blocks, 'consistent');
  assert.deepEqual(blocks[1], para('Don\u2019t go. DON\u2019T LEAVE.'));
});

test('"it\'s been" and "I\'d" are named only, as they may stand for has, had or would; "it\'s ready" is fixed', () => {
  const blocks = [para("It's been a week. I'd go. It's ready.")];
  const messages = ours(lint(blocks, String, { contractions: 'avoid' })).map((p) => p.message);
  assert.equal(messages.length, 3);
  assert.match(messages[0], /^"It's" where lint\.contractions avoid; it may stand for has, had or would, so write it out by hand$/);
  assert.match(messages[1], /^"I'd" .*write it out by hand$/);
  assert.deepEqual(fix(blocks, 'avoid'), [{ rule: 'contractions', path: '/blocks/0', message: "It's -> It is" }]);
  assert.deepEqual(blocks, [para("It's been a week. I'd go. It is ready.")]);
});

test('quoted words, quote blocks, code, headings and words like "its" or "well" are left alone', () => {
  const blocks = [
    { type: 'heading', level: 2, content: [text("Don't panic")] },
    para('He said "don\'t touch it" and \u201cwe can\u2019t\u201d, and its well is fine.'),
    { type: 'quote', content: [text("I won't go.")] },
    { type: 'code', language: 'bash', code: "echo don't" },
    para(text("don't", ['code'])),
  ];
  assert.deepEqual(ours(lint(blocks, String, { contractions: 'avoid' })), []);
  assert.deepEqual(fix(blocks, 'avoid'), []);
});

test('off by default; lint.severity off silences it; a wrong value is refused; MCP lint gives the CLI\'s rows and fix', async () => {
  const doc = { blocks: [para("Don't run it. We can't stop."), para('Do not go.')] };
  assert.deepEqual(await problemsOf(doc), []);
  assert.deepEqual(ours(lint(doc.blocks)), []);
  assert.deepEqual(await mcp(doc), []);
  assert.deepEqual(fix(structuredClone(doc.blocks), undefined), [], 'no fix while the rule is off');
  assert.deepEqual(await problemsOf(doc, { lint: { contractions: 'avoid', severity: { contractions: 'off' } } }), []);
  const e = await callTool({}, 'lint', { doc, config: style('sometimes') }).then(() => null, (err) => err);
  assert.match(e?.message ?? '', /"lint\.contractions" must be "use", "avoid" or "consistent"/);
  const fromCli = await problemsOf(doc, style('consistent'));
  assert.deepEqual(fromCli.map((p) => p.path), ['/blocks/1']);
  assert.deepEqual((await mcp(doc, style('consistent'))).map(row), fromCli.map(row));
  const fixed = (await callTool({}, 'lint', { doc, config: style('consistent'), fix: true, only: ['contractions'] })).structuredContent;
  assert.deepEqual(fixed.doc.blocks, JSON.parse((await cli(doc, style('consistent'), ['--fix', '--only', 'contractions'])).stdout).blocks);
  assert.deepEqual(fixed.doc.blocks[1], para("Don't go."));
});
