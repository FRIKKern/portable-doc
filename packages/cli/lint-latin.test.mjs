// SPDX-License-Identifier: Apache-2.0
// lint's latin-abbreviations: e.g., i.e., etc., et al., cf., viz., vs. and via in English words; off until
// lint.latinAbbreviations, lint --fix writing the common ones as plain words, and the same rows from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixLatin, latinProblems } from './lint-latin.js';

const ON = { lint: { latinAbbreviations: true } };
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const ours = (problems) => problems.filter((p) => p.rule === 'latin-abbreviations');
const row = ({ rule, path, message }) => ({ rule, path, message });

/** Runs the CLI's lint on the doc `blocks` (with `config` as its portable-doc.json, in a temp git root): { problems, doc }, the doc read back after `args`. */
async function cli(blocks, config, args = ['--json']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'latin-abbreviations-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify({ blocks }));
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', 'doc.json', ...args], io);
    r.doc = JSON.parse(fs.readFileSync(path.join(root, 'doc.json'), 'utf8'));
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  assert.ok(r.status < 2, r.stderr);
  return { problems: args.includes('--json') ? ours(JSON.parse(r.stdout)) : [], doc: r.doc };
}

const fixed = async (blocks, config = ON) => (await cli(blocks, config, ['--fix', '--write'])).doc.blocks;
const mcp = async (blocks, config) => ours((await callTool({}, 'lint', { doc: { blocks }, ...(config ? { config } : {}) })).structuredContent.problems);

test('"tools, e.g. lint" is fixed to "tools, for example lint"; i.e., vs. and cf. too, capitals, punctuation and marks kept', async () => {
  const { problems } = await cli([para('tools, e.g. lint')], ON);
  assert.deepEqual(problems.map(row), [{ rule: 'latin-abbreviations', path: '/blocks/0', message: '"e.g." trips up many readers and translation tools; write "for example"' }]);
  assert.ok(LINT_FIXABLE.has('latin-abbreviations'));
  assert.deepEqual(await fixed([para('tools, e.g. lint')]), [para('tools, for example lint')]);
  assert.deepEqual(await fixed([para('E.g., one; i.e., two; ie. three; tide vs. wind; cf. the table')]), [para('For example, one; that is, two; that is three; tide versus wind; compare the table')]);
  assert.deepEqual(await fixed([para('Pick a ', text('format, e.g.', ['bold']), ' Markdown.')]), [para('Pick a ', text('format, for example', ['bold']), ' Markdown.')]);
});

test('"files, etc." at a sentence end becomes "files, and so on." with one full stop', async () => {
  assert.deepEqual(await fixed([para('Keep the files, etc.')]), [para('Keep the files, and so on.')]);
  assert.deepEqual(await fixed([para('Keep the files, etc. Then sail.')]), [para('Keep the files, and so on. Then sail.')]);
  assert.deepEqual(await fixed([para('Keep the files, etc.. Then sail.')]), [para('Keep the files, and so on. Then sail.')]);
  assert.deepEqual(await fixed([para('Keep the files, etc., then sail.')]), [para('Keep the files, and so on, then sail.')]);
});

test('"via", "viz." and "et al." are reported only; a citation\'s et al. is left alone', async () => {
  const blocks = [para('Go via the gate, viz. the north one, as Berg et al. found.'), para('As shown by Berg et al. (2020) and Berg et al., 2021.')];
  const { problems } = await cli(blocks, ON);
  assert.deepEqual(problems.map((p) => p.message.split(' trips')[0]), ['"via"', '"viz."', '"et al."']);
  assert.match(problems[0].message, /write "through", "by" or "using" \(lint --fix leaves it\)$/);
  assert.deepEqual(await fixed(blocks), blocks);
});

test('lint.latinKeep ["vs."] silences vs.; a wrong entry is named', async () => {
  const blocks = [para('Tide vs. wind, e.g. today.')];
  assert.deepEqual((await cli(blocks, { lint: { latinAbbreviations: true, latinKeep: ['vs.'] } })).problems.map((p) => p.message.split(' trips')[0]), ['"e.g."']);
  assert.deepEqual(await fixed(blocks, { lint: { latinAbbreviations: true, latinKeep: ['vs.'] } }), [para('Tide vs. wind, for example today.')]);
  const e = await callTool({}, 'lint', { doc: { blocks: [] }, config: { lint: { latinAbbreviations: true, latinKeep: ['e.g'] } } }).then(() => null, (err) => err);
  assert.match(e?.message ?? '', /"lint\.latinKeep" must be a list of the abbreviations the team allows/);
});

test('text in code, quotes, quote and footnote blocks, link addresses and words like trivia is skipped; a doc in another language too', async () => {
  const blocks = [
    para('Run ', text('ls e.g. -la', ['code']), ', as "e.g. this" says, and read ', { type: 'link', href: 'https://example.com/e.g./via', children: [text('the page')] }, ' on trivia and viaducts.'),
    { type: 'code', lang: 'text', code: 'e.g. etc. via' },
    { type: 'blockquote', content: [text('e.g. quoted')], attribution: 'Berg et al.' },
    { type: 'footnote', notes: [{ id: 'a', text: 'cf. Berg' }] },
  ];
  assert.deepEqual((await cli(blocks, ON)).problems, []);
  assert.deepEqual(ours(lint([para('tools, e.g. lint')], String, { latinAbbreviations: true, meta: { lang: 'nb' } })), []);
  assert.equal(ours(lint([para('tools, e.g. lint')], String, { latinAbbreviations: true, meta: { lang: 'en-GB' } })).length, 1);
});

test('off by default and with lint.latinAbbreviations false; lint.severity off silences it', async () => {
  const blocks = [para('tools, e.g. lint, etc.')];
  assert.deepEqual((await cli(blocks)).problems, []);
  assert.deepEqual((await cli(blocks, { lint: { latinAbbreviations: false } })).problems, []);
  assert.deepEqual((await cli(blocks, { lint: { latinAbbreviations: true, severity: { 'latin-abbreviations': 'off' } } })).problems, []);
  assert.deepEqual(await fixed(blocks, null), blocks);
  assert.deepEqual(ours(lint(blocks)), []);
  assert.deepEqual(await mcp(blocks), []);
});

test('MCP lint gives the CLI\'s rows, and its fix writes the same plain words', async () => {
  const blocks = [para('Tide vs. wind, e.g. today, via the gate, etc.')];
  const config = { lint: { latinAbbreviations: true, latinKeep: ['via'] } };
  const fromCli = (await cli(blocks, config)).problems;
  assert.deepEqual(fromCli.map((p) => p.message.split(' trips')[0]), ['"vs."', '"e.g."', '"etc."']);
  assert.deepEqual((await mcp(blocks, config)).map(row), fromCli.map(row));
  const out = (await callTool({}, 'lint', { doc: { blocks }, config, fix: true })).structuredContent;
  assert.deepEqual(out.doc.blocks, await fixed(blocks, config));
  assert.deepEqual(out.doc.blocks, [para('Tide versus wind, for example today, via the gate, and so on.')]);
});

test('opening quote marks left open, each before an e.g., are read in linear time and quote nothing', () => {
  const runs = ['\u201c e.g. ', '\u201e e.g. ', '\u00ab e.g. '].map((run) => run.repeat(20000));
  let blocks = runs.map((run) => para(run));
  const problems = underBudget(250, () => latinProblems(blocks, ON.lint));
  assert.equal(problems.length, 60000);
  assert.deepEqual(new Set(problems.map((p) => p.path)), new Set(['/blocks/0', '/blocks/1', '/blocks/2']));
  const before = () => {
    blocks = runs.map((run) => para(run));
  };
  assert.equal(underBudget(250, () => fixLatin(blocks, ON.lint), 'fixLatin', { before }).length, 60000);
  assert.deepEqual(blocks, ['\u201c', '\u201e', '\u00ab'].map((mark) => para(`${mark} for example `.repeat(20000))));
});

test('many quoted words between many hits are told apart in linear time; a hit inside quotes is still left alone', () => {
  const blocks = [para(`${'"a" e.g. \u201cb\u201d i.e. \u201ec\u201c vs. \u00abd\u00bb cf. '.repeat(10000)}"e.g." \u201ei.e.\u201d \u00abvs.\u00bb \u201c via \u201d`)];
  const problems = underBudget(250, () => latinProblems(blocks, ON.lint));
  assert.equal(problems.length, 40000);
  assert.deepEqual(problems.slice(0, 4).map((p) => p.message.split(' trips')[0]), ['"e.g."', '"i.e."', '"vs."', '"cf."']);
});

test('text 98 sections deep beside a blockquote is checked in linear time, its path not cut at every / again', () => {
  let inner = Array.from({ length: 16000 }, () => para('e.g. here'));
  for (let i = 0; i < 98; i++) inner = [{ type: 'section', blocks: inner }];
  const blocks = [{ type: 'blockquote', content: [text('e.g. there')] }, ...inner];
  const problems = underBudget(250, () => latinProblems(blocks, ON.lint));
  assert.equal(problems.length, 16000);
  assert.equal(problems[0].path, `/blocks/1${'/blocks/0'.repeat(98)}`);
  assert.equal(problems[15999].path, `/blocks/1${'/blocks/0'.repeat(97)}/blocks/15999`);
});
