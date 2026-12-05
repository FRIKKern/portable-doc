// SPDX-License-Identifier: Apache-2.0
// contractions: with portable-doc.json's lint.contractions, "don't" where the team writes the words out,
// "do not" where it writes contractions, or the doc's less used form are named; lint --fix writes the
// team's form, capitals and a curly apostrophe kept; an "it's" that may be "it has" is named only;
// quotes, headings and code are left alone; off without lint.contractions; MCP lint agrees.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { contractionProblems, fixContractions } from './lint-contractions.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const doc = () => ({
  blocks: [
    { type: 'heading', level: 2, content: [text("Don't skip this")] },
    para("Don't run it ", text('twice', ['bold']), '. It\'s been a long day.'),
    para('The guard says "don\'t go" and ', text("don't", ['code']), ' is a flag.'),
  ],
});
const avoid = { lint: { contractions: 'avoid' } };
const words = (blocks) => blocks.map((b) => b.content.map((c) => c.value).join(''));
const fixed = (blocks, contractions) => {
  fixDoc(blocks, new Set(), undefined, undefined, false, undefined, { contractions });
  return words(blocks);
};

/** The CLI's reply to `args`, run in a temp git root holding doc.json and `config` (null: none) as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'contractions-'));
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
  }
  return r;
}

test('with lint.contractions avoid, "Don\'t" is named and "it\'s been" is named for a person; the heading, the quote and code are left', async () => {
  const r = await cli(avoid, ['lint', 'doc.json', '--json', '--only', 'contractions']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((p) => [p.path, p.message]), [
    ['/blocks/1', '"Don\'t" where the team writes the words out (lint.contractions avoid): write "Do not"'],
    ['/blocks/1', '"It\'s" where the team writes the words out (lint.contractions avoid); it may be "It is" or "It has" here: write it out by hand'],
  ]);
});

test('lint --fix under avoid writes "Do not run", the bold mark kept, and leaves "It\'s been", the heading, the quote and code', async () => {
  const r = await cli(avoid, ['lint', 'doc.json', '--fix', '--write', '--only', 'contractions']);
  assert.equal(r.status, 1, r.stderr + r.stdout);
  assert.match(r.stderr, /doc\.json: fixed contractions at \/blocks\/1: Don't -> Do not\n/);
  const out = JSON.parse(fs.readFileSync(path.join(r.dir, 'doc.json'), 'utf8'));
  assert.deepEqual(out.blocks[1], para('Do not run it ', text('twice', ['bold']), '. It\'s been a long day.'));
  assert.deepEqual(out.blocks.filter((_, i) => i !== 1), doc().blocks.filter((_, i) => i !== 1));
});

test('under use, "do not" becomes "don\'t", in the apostrophe the doc writes; "you have" contracts only before a participle; "Yes, it is." stays', () => {
  assert.deepEqual(fixed([para('Do not run. You will not stop. I am here. Cannot go.')], 'use'), ["Don't run. You won't stop. I'm here. Can't go."]);
  assert.deepEqual(fixed([para('Do not run. Isn\u2019t it?')], 'use'), ['Don\u2019t run. Isn\u2019t it?']);
  assert.deepEqual(fixed([para('You have two. You have been told. Yes, it is.')], 'use'), ["You have two. You've been told. Yes, it is."]);
  assert.deepEqual(fixed([para('DO NOT touch.')], 'use'), ["DON'T touch."]);
});

test('under consistent, the form less of the doc uses is named and fixed; a tie names nothing', () => {
  const blocks = [para("Don't go. Can't stop."), para('Do not stop.')];
  assert.deepEqual(contractionProblems(blocks, 'consistent').map((p) => [p.path, p.message]), [['/blocks/1', '"Do not" where most of this doc writes contractions (2 to 1): write "Don\'t"']]);
  assert.deepEqual(fixed(blocks, 'consistent'), ["Don't go. Can't stop.", "Don't stop."]);
  assert.deepEqual(contractionProblems([para("Don't go. Do not stop.")], 'consistent'), []);
});

test('a curly apostrophe is kept and read as one: "It\u2019s fine" is fixed under avoid', () => {
  assert.deepEqual(fixed([para('It\u2019s fine and we\u2019re done.')], 'avoid'), ['It is fine and we are done.']);
  const blocks = [para("It's been long.")];
  assert.deepEqual(fixContractions(blocks, 'avoid'), []);
  assert.equal(contractionProblems(blocks, 'avoid').length, 1);
});

test('without lint.contractions the rule is off, and a value it does not know is a usage error', async () => {
  const off = await cli(null, ['lint', 'doc.json', '--json', '--only', 'contractions']);
  assert.equal(off.status, 0, off.stderr);
  assert.deepEqual(JSON.parse(off.stdout), []);
  assert.deepEqual(lint(doc().blocks).filter((p) => p.rule === 'contractions'), []);
  const bad = await cli({ lint: { contractions: 'never' } }, ['lint', 'doc.json']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"lint\.contractions" must be "use", "avoid" or "consistent"/);
});

test('MCP lint with lint.contractions in its config gives what the CLI gives, and fix writes the same', async () => {
  const { problems } = (await callTool({}, 'lint', { doc: doc(), config: avoid, only: ['contractions'] })).structuredContent;
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), JSON.parse((await cli(avoid, ['lint', 'doc.json', '--json', '--only', 'contractions'])).stdout));
  const reply = (await callTool({}, 'lint', { doc: doc(), config: avoid, only: ['contractions'], fix: true })).structuredContent;
  assert.deepEqual(reply.doc.blocks[1].content[0], text('Do not run it '));
  assert.deepEqual(reply.problems.map((p) => p.message), [JSON.parse((await cli(avoid, ['lint', 'doc.json', '--json', '--only', 'contractions'])).stdout)[1].message]);
});
