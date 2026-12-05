// SPDX-License-Identifier: Apache-2.0
// lint --summary and check --summary: a table of problems per rule with the docs each reaches,
// sorted by count, the docs with the most problems and the totals, in 80 columns; --summary-only
// drops the problem lines, --json carries the summary object, and the summary counts only the
// problems reported (lint.severity's severities, a baseline's old problems left out). Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { problemSummary, summaryLines } from './lint-summary.js';

/** A temp git root holding docs/a.json to docs/f.json: five with problems from three rules, f clean. */
function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-summary-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  // [repeated-word, heading-punctuation, heading-jump] per doc: 6 in 4 docs, 3 in 3, 2 in 2.
  const plan = { a: [3, 1, 1], b: [1, 1, 0], c: [1, 1, 0], d: [1, 0, 0], e: [0, 0, 1], f: [0, 0, 0] };
  for (const [name, [repeated, punct, jump]] of Object.entries(plan)) {
    const blocks = [{ id: 'top', type: 'heading', level: 2, text: punct ? 'Tides.' : 'Tides' }];
    if (jump) blocks.push({ id: 'deep', type: 'heading', level: 4, text: 'Depth' });
    for (let i = 0; i < repeated; i++) blocks.push({ id: `p${i}`, type: 'paragraph', text: `Moor the the boat ${i}.` });
    blocks.push({ id: 'end', type: 'paragraph', text: 'The harbour is calm.' });
    fs.writeFileSync(path.join(dir, 'docs', `${name}.json`), JSON.stringify({ title: name, blocks }));
  }
  return dir;
}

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

const RULES = [
  { rule: 'repeated-word', severity: 'warning', problems: 6, docs: 4 },
  { rule: 'heading-punctuation', severity: 'warning', problems: 3, docs: 3 },
  { rule: 'heading-jump', severity: 'warning', problems: 2, docs: 2 },
];
const TOP = [
  { doc: 'docs/a.json', problems: 5 },
  { doc: 'docs/b.json', problems: 2 },
  { doc: 'docs/c.json', problems: 2 },
  { doc: 'docs/d.json', problems: 1 },
  { doc: 'docs/e.json', problems: 1 },
];

test('lint --summary prints the problems, then a rule table by count, the top docs and the totals, in 80 columns', async () => {
  const dir = repo();
  const r = await call(dir, ['lint', 'docs', '--summary', '--no-config']);
  assert.equal(r.status, 1);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.filter((l) => /^docs\/[a-f]\.json: /.test(l)).length, 11);
  const table = lines.slice(lines.indexOf('') + 1);
  assert.match(table[0], /^rule +severity +problems +docs$/);
  assert.match(table[1], /^repeated-word +warning +6 +4$/);
  assert.match(table[2], /^heading-punctuation +warning +3 +3$/);
  assert.match(table[3], /^heading-jump +warning +2 +2$/);
  assert.equal(table[4], '');
  assert.match(table[5], /^doc +problems$/);
  assert.deepEqual(table.slice(6, 11).map((l) => l.split(/ +/)), TOP.map((t) => [t.doc, `${t.problems}`]));
  assert.equal(table.at(-1), 'total: 11 problems from 3 rules in 5 of 6 docs');
  for (const l of lines) assert.ok(l.length <= 80 || /^docs\//.test(l), `over 80 columns: ${l}`);
});

test('lint --summary-only omits the problem lines, and --json carries the summary object beside them', async () => {
  const dir = repo();
  const only = await call(dir, ['lint', 'docs', '--summary-only', '--no-config']);
  assert.equal(only.status, 1);
  assert.doesNotMatch(only.stdout, /^docs\/a\.json: /m);
  assert.match(only.stdout, /^rule +severity/);
  assert.match(only.stdout, /^total: 11 problems from 3 rules in 5 of 6 docs\n$/m);
  const json = JSON.parse((await call(dir, ['lint', 'docs', '--summary', '--json', '--no-config'])).stdout);
  assert.equal(json.problems.length, 6);
  assert.deepEqual(json.summary, { rules: RULES, top: TOP, totals: { problems: 11, rules: 3, docs: 5, checked: 6 } });
  assert.deepEqual(Object.keys(JSON.parse((await call(dir, ['lint', 'docs', '--summary-only', '--json', '--no-config'])).stdout)), ['summary']);
  assert.equal((await call(dir, ['lint', 'docs', '--summary', '--format', 'compact'])).status, 2);
  assert.equal((await call(dir, ['lint', 'docs', '--summary', '--summary-only'])).status, 2);
});

test('lint --summary honours lint.severity: a rule set to error says so, one set to off is not counted', async () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { severity: { 'heading-jump': 'error', 'heading-punctuation': 'off' } } }));
  const { summary } = JSON.parse((await call(dir, ['lint', 'docs', '--summary-only', '--json'])).stdout);
  assert.deepEqual(summary.rules, [RULES[0], { ...RULES[2], severity: 'error' }]);
  assert.deepEqual(summary.totals, { problems: 8, rules: 2, docs: 5, checked: 6 });
});

test('check --summary covers every check, and with a baseline counts only the new problems', async () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'docs/g.json'), JSON.stringify({ title: 'g', blocks: [{ id: 'x', type: 'paragraph', content: [{ type: 'text', value: 'the guide', marks: [{ type: 'link', href: './missing.json' }] }] }] }));
  let r = await call(dir, ['check', 'docs', '--summary', '--no-config']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^docs\/g\.json: links missing at \/blocks\/0: /m);
  assert.match(r.stdout, /^check\/rule +severity +problems +docs$/m);
  assert.match(r.stdout, /^lint\/repeated-word +warning +6 +4$/m);
  assert.match(r.stdout, /^links\/missing +error +1 +1$/m);
  assert.match(r.stdout, /^total: 12 problems from 4 rules in 6 of 7 docs\nvalidate: 0 problems\n/m);
  const only = await call(dir, ['check', 'docs', '--summary-only', '--no-config']);
  assert.doesNotMatch(only.stdout, /^docs\/g\.json: /m);
  assert.match(only.stdout, /^lint: 11 problems$/m);
  // Recorded once, then one new problem: the summary counts that one only.
  assert.equal((await call(dir, ['check', 'docs', '--write-baseline', 'base.json', '--no-config'])).status, 0);
  fs.writeFileSync(path.join(dir, 'docs/f.json'), JSON.stringify({ title: 'f', blocks: [{ id: 'n', type: 'paragraph', text: 'Coil the the rope.' }] }));
  r = await call(dir, ['check', 'docs', '--baseline', 'base.json', '--summary', '--json', '--no-config']);
  assert.equal(r.status, 1);
  const json = JSON.parse(r.stdout);
  assert.equal(json.baselined, 12);
  assert.deepEqual(json.summary, { rules: [{ check: 'lint', rule: 'repeated-word', severity: 'warning', problems: 1, docs: 1 }], top: [{ doc: 'docs/f.json', problems: 1 }], totals: { problems: 1, rules: 1, docs: 1, checked: 7 } });
  assert.equal((await call(dir, ['check', 'docs', '--summary', '--sarif', '--no-config'])).status, 2);
});

test('long rule names keep their head and long doc names their end, an ellipsis for the rest; ten docs at most', () => {
  const rule = `a-rule-${'x'.repeat(80)}`;
  const doc = `docs/${'deep/'.repeat(20)}last.json`;
  // The long-named doc has two problems, so it leads the top docs.
  const rows = [{ file: doc, rule }, ...Array.from({ length: 12 }, (_, i) => ({ file: i ? `docs/${i}.json` : doc, rule }))];
  const s = problemSummary(rows, 12);
  assert.equal(s.top.length, 10);
  const lines = summaryLines(s);
  for (const l of lines) assert.ok(l.length <= 80, `over 80 columns: ${l}`);
  assert.match(lines[1], /^a-rule-x+… +warning +13 +12$/);
  assert.match(lines[3], /^the 10 docs with the most +problems$/);
  assert.match(lines[4], /^…[a-z/]*\/last\.json +2$/);
  assert.deepEqual(summaryLines(problemSummary([], 3)), ['total: 0 problems from 0 rules in 0 of 3 docs']);
});
