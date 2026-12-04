// SPDX-License-Identifier: Apache-2.0
// lint --summary and check --summary: a table of problems per rule with the docs each touches, the
// docs with the most, and totals, in 80 columns; --summary-only prints just that, --json carries it
// as a summary object, and with a baseline it counts only the new problems.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { clip, problemSummary, summaryText } from './problem-summary.js';

const text = (value) => [{ type: 'text', value }];
const heading = (level, value) => ({ type: 'heading', level, content: text(value) });
const image = { type: 'image', src: 'https://example.com/boat.png' }; // image-alt
const empty = { type: 'paragraph', content: [] }; // empty-paragraph
const jump = [heading(1, 'Tides'), heading(3, 'Spring tides')]; // heading-jump
const fine = { type: 'paragraph', content: text('High water comes at noon.') };

// Three rules over five docs: image-alt 6 in 3 docs, empty-paragraph 3 in 3, heading-jump 2 in 2.
const DOCS = {
  'a.json': [...jump, image, image, image, empty],
  'b.json': [image, image, empty, fine],
  'c.json': [image, fine],
  'd.json': [empty, fine],
  'e.json': [...jump, fine],
};

/** A temp folder, a git root, with the docs under docs/ and, when given, portable-doc.json holding `config`. */
function folder(config) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-summary-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  for (const [name, blocks] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, 'docs', name), JSON.stringify({ blocks }));
  return dir;
}

/** main(args) run in `dir`, as { status, stdout, stderr }. */
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true, env: {} };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const RULES = [
  { rule: 'image-alt', severity: 'warning', problems: 6, docs: 3 },
  { rule: 'empty-paragraph', severity: 'warning', problems: 3, docs: 3 },
  { rule: 'heading-jump', severity: 'warning', problems: 2, docs: 2 },
];
const TOP = [{ doc: 'docs/a.json', problems: 5 }, { doc: 'docs/b.json', problems: 3 }, { doc: 'docs/c.json', problems: 1 }, { doc: 'docs/d.json', problems: 1 }, { doc: 'docs/e.json', problems: 1 }];
const narrow = (out) => out.split('\n').every((l) => [...l].length <= 80);

test('lint --summary prints the problems, then the rules by count with docs affected, the top docs and totals', async () => {
  const r = await call(folder(), ['lint', 'docs', '--summary']);
  assert.equal(r.status, 1, r.stderr);
  const [lines, table, top, totals] = r.stdout.split('\n\n');
  assert.equal(lines.split('\n').length, 11);
  assert.match(lines, /^docs\/a\.json: heading-jump at /m);
  const rows = table.split('\n').map((l) => l.split(/ {2,}/));
  assert.deepEqual(rows, [['rule', 'severity', 'problems', 'docs'], ...RULES.map((x) => [x.rule, x.severity, String(x.problems), String(x.docs)])]);
  assert.deepEqual(top.split('\n').slice(1).map((l) => l.split(/ {2,}/)), TOP.map((t) => [t.doc, String(t.problems)]));
  assert.equal(totals, '11 problems in 5 docs from 3 rules\n');
  assert.ok(narrow(r.stdout.slice(r.stdout.indexOf('\n\nrule'))));
});

test('lint --summary-only prints the summary alone; --json carries the summary object beside the problems', async () => {
  const dir = folder();
  const only = await call(dir, ['lint', 'docs', '--summary-only']);
  assert.equal(only.status, 1);
  assert.doesNotMatch(only.stdout, / at \/blocks\//);
  assert.match(only.stdout, /^rule {2,}severity {2,}problems {2,}docs$/m);
  const json = JSON.parse((await call(dir, ['lint', 'docs', '--summary', '--json'])).stdout);
  assert.equal(json.problems.length, 5);
  assert.deepEqual(json.summary, { rules: RULES, top: TOP, totals: { problems: 11, docs: 5, rules: 3 } });
  assert.deepEqual(Object.keys(JSON.parse((await call(dir, ['lint', 'docs', '--summary-only', '--json'])).stdout)), ['summary']);
  assert.equal((await call(dir, ['lint', 'docs', '--summary', '--format', 'compact'])).status, 2);
  assert.equal((await call(dir, ['lint', 'docs', '--summary', '--summary-only'])).status, 2);
});

test("lint --summary gives each rule the severity portable-doc.json's lint.severity lists it with, and leaves off rules out", async () => {
  const dir = folder({ lint: { severity: { 'heading-jump': 'error', 'empty-paragraph': 'off' } } });
  const { summary } = JSON.parse((await call(dir, ['lint', 'docs', '--summary-only', '--json'])).stdout);
  assert.deepEqual(summary.rules, [RULES[0], { ...RULES[2], severity: 'error' }]);
  assert.deepEqual(summary.totals, { problems: 8, docs: 4, rules: 2 });
});

test('check --summary counts each check/rule, validate and links too, and with a baseline only the new problems', async () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'docs', 'f.json'), JSON.stringify({ blocks: [{ type: 'paragraph', content: [{ type: 'link', href: './gone.json', children: text('the old page') }] }] }));
  let r = await call(dir, ['check', 'docs', '--summary', '--no-config']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^lint: 11 problems\nlinks: 1 problem\n\nrule {2,}severity/m);
  assert.match(r.stdout, /^lint\/image-alt {2,}warning {2,}6 {2,}3$/m);
  assert.match(r.stdout, /^links\/\S+ {2,}error {2,}1 {2,}1$/m);
  assert.match(r.stdout, /^12 problems in 6 docs from 4 rules$/m);
  assert.ok(narrow(r.stdout.slice(r.stdout.indexOf('\n\nrule'))));
  r = await call(dir, ['check', 'docs', '--summary-only', '--no-config']);
  assert.doesNotMatch(r.stdout, / at \/blocks\/|^lint: /m);
  assert.equal((await call(dir, ['check', 'docs', '--write-baseline', 'base.json', '--no-config'])).status, 0);
  fs.writeFileSync(path.join(dir, 'docs', 'd.json'), JSON.stringify({ blocks: [empty, fine, ...jump] }));
  const json = JSON.parse((await call(dir, ['check', 'docs', '--baseline', 'base.json', '--summary', '--json', '--no-config'])).stdout);
  assert.equal(json.problems.length, 1);
  assert.deepEqual(json.summary, { rules: [{ rule: 'lint/heading-jump', severity: 'warning', problems: 1, docs: 1 }], top: [{ doc: 'docs/d.json', problems: 1 }], totals: { problems: 1, docs: 1, rules: 1 } });
  assert.equal((await call(dir, ['check', 'docs', '--summary', '--github', '--no-config'])).status, 2);
});

test('a long rule name or doc path is cut with an ellipsis to fit 80 columns', () => {
  const rule = `lint/${'very-long-rule-name-'.repeat(5)}`;
  const doc = `docs/${'deep/'.repeat(20)}guide.json`;
  const out = summaryText(problemSummary([{ doc, rule, severity: 'warning' }]));
  assert.ok(narrow(out), out);
  assert.match(out, /^lint\/very-long-rule-name-.*… {2}warning {10}1 {7}1$/m);
  assert.match(out, /^….*\/guide\.json {2,}1$/m);
  assert.equal(clip('abcdef', 4), 'abc…');
  assert.equal(clip('abcdef', 4, true), '…def');
  assert.equal(summaryText(problemSummary([])), 'summary: no problems\n');
});
