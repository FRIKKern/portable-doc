// SPDX-License-Identifier: Apache-2.0
// typography: with portable-doc.json's lint.quotes, two spaces between words, a space before punctuation,
// -- for a dash and straight quotes where the team writes curly ones are named; lint --fix sets each in the
// doc language's way (quotes by meta.lang, a narrow space in French), marks kept; code is left alone; off
// without lint.quotes; MCP lint with that config agrees.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';
import { typographyProblems } from './lint-typography.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const doc = (lang = 'en') => ({
  meta: { lang },
  blocks: [
    para('Say "go" to the crew  now , then ', text('sail -- fast', ['bold']), '.'),
    { type: 'code', lang: 'sh', value: 'run  --flag "go" ,' },
    para('Run ', text('--flag  "x"', ['code']), ' first.'),
  ],
});
const curly = { lint: { quotes: 'curly', dash: 'en' } };

/** The CLI's reply to `args`, run in a temp git root holding doc.json (in `lang`) and `config` (null: none) as portable-doc.json. */
async function cli(config, args, lang = 'en') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'typography-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc(lang)));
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

const fixed = (blocks, options) => {
  fixDoc(blocks, new Set(), undefined, undefined, false, undefined, options);
  return blocks.map((b) => b.content.map((c) => c.value).join(''));
};

test('with lint.quotes curly, the space before a comma, two spaces, -- and straight quotes are named; code is left alone', async () => {
  const r = await cli(curly, ['lint', 'doc.json', '--json', '--only', 'typography']);
  assert.equal(r.status, 1, r.stderr);
  const problems = JSON.parse(r.stdout);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0', '/blocks/0', '/blocks/0', '/blocks/0']);
  assert.deepEqual(problems.map((p) => p.message), [
    'a space before ","; take it out',
    'two or more spaces between words; write one',
    'straight quotes where the team writes curly ones (lint.quotes curly): write \u201c \u201d',
    '"--" between words; write an en dash (\u2013)',
  ]);
});

test('lint --fix sets each, the bold mark kept, quotes in the doc language: \u201cgo\u201d for en, \u00abgo\u00bb for nb', async () => {
  const r = await cli(curly, ['lint', 'doc.json', '--fix', '--write', '--only', 'typography']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stderr, /doc\.json: fixed typography at \/blocks\/0: " ," -> ","\n/);
  const out = JSON.parse(fs.readFileSync(path.join(r.dir, 'doc.json'), 'utf8'));
  assert.deepEqual(out.blocks[0], para('Say \u201cgo\u201d to the crew now, then ', text('sail \u2013 fast', ['bold']), '.'));
  assert.deepEqual(out.blocks.slice(1), doc().blocks.slice(1), 'code blocks and code marks keep -- and straight quotes');
  const nb = await cli(curly, ['lint', 'doc.json', '--fix', '--write', '--only', 'typography'], 'nb');
  assert.equal(JSON.parse(fs.readFileSync(path.join(nb.dir, 'doc.json'), 'utf8')).blocks[0].content[0].value, 'Say \u00abgo\u00bb to the crew now, then ');
  assert.deepEqual(fixed([para('Sie sagt "los" und don\'t.')], { quotes: 'curly', lang: 'de-DE' }), ['Sie sagt \u201elos\u201c und don\u2019t.']);
});

test('a quote opened in one text leaf closes in the next; em dashes with lint.dash em; straight quotes with lint.quotes straight', () => {
  assert.deepEqual(fixed([para('He said "go ', text('now', ['bold']), '" then.')], { quotes: 'curly' }), ['He said \u201cgo now\u201d then.']);
  assert.deepEqual(fixed([para('a -- b and a---b, but run --flag')], { quotes: 'any', dash: 'em' }), ['a \u2014 b and a\u2014b, but run --flag']);
  assert.deepEqual(fixed([para('Say "go" -- now.')], { quotes: 'any' }), ['Say "go" \u2013 now.']);
  assert.deepEqual(fixed([para('\u201cgo\u201d, don\u2019t')], { quotes: 'straight' }), ['"go", don\'t']);
  assert.deepEqual(typographyProblems([para('Say "go".')], { quotes: 'any' }), [], 'any leaves quotes alone');
});

test('French wants a narrow no-break space before ; : ! ?, and none before , or .', () => {
  assert.deepEqual(fixed([para('Bonjour ! Oui , non.')], { quotes: 'any', lang: 'fr' }), ['Bonjour\u202f! Oui, non.']);
  assert.deepEqual(typographyProblems([para('Bonjour\u202f! Oui\u00a0: non.')], { quotes: 'any', lang: 'fr' }), []);
  assert.deepEqual(fixed([para('Hello ! Yes .')], { quotes: 'any', lang: 'en' }), ['Hello! Yes.']);
});

test('without lint.quotes the rule is off, and a value it does not know is a usage error', async () => {
  const off = await cli(null, ['lint', 'doc.json', '--json', '--only', 'typography']);
  assert.equal(off.status, 0, off.stderr);
  assert.deepEqual(JSON.parse(off.stdout), []);
  assert.deepEqual(lint(doc().blocks, String, { meta: { lang: 'en' } }).filter((p) => p.rule === 'typography'), []);
  const bad = await cli({ lint: { quotes: 'smart' } }, ['lint', 'doc.json']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"lint\.quotes" must be "any", "curly" or "straight"/);
  const dash = await cli({ lint: { quotes: 'any', dash: 'long' } }, ['lint', 'doc.json']);
  assert.match(dash.stderr, /"lint\.dash" must be "en" or "em"/);
});

test('a 1 MB run of spaces, commas and hyphens is scanned in linear time', () => {
  const run = [para('a  , --'.repeat(150000))];
  assert.equal(underBudget(1500, () => typographyProblems(run, { quotes: 'curly' })).length, 2);
});

test('MCP lint with lint.quotes in its config gives what the CLI gives, and fix writes the same', async () => {
  const { problems } = (await callTool({}, 'lint', { doc: doc(), config: curly, only: ['typography'] })).structuredContent;
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), JSON.parse((await cli(curly, ['lint', 'doc.json', '--json', '--only', 'typography'])).stdout), 'MCP adds each row its severity and its rule\'s uri');
  const reply = (await callTool({}, 'lint', { doc: doc('nb'), config: curly, only: ['typography'], fix: true })).structuredContent;
  assert.equal(reply.doc.blocks[0].content[0].value, 'Say \u00abgo\u00bb to the crew now, then ');
  assert.deepEqual(reply.problems, []);
});
