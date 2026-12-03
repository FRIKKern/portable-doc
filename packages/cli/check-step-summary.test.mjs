// SPDX-License-Identifier: Apache-2.0
// check --github appends a Markdown job summary to the file GITHUB_STEP_SUMMARY names: passed or
// failed, a count per check and the first problems, escaped; nothing when the variable is unset.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { stepSummary } from './check-step-summary.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-step-summary-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args, env) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, env };
  r.status = await main(args, io);
  return r;
}

const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });

/** A folder under the temp folder holding `docs`, a map from file name to doc. */
function folder(name, docs) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  for (const [file, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, file), JSON.stringify(doc, null, 2));
  return dir;
}

// Three problems: one lint (image-alt), one links (missing) and one more lint (image-alt).
let made = 0;
const three = () =>
  folder(`three-${(made += 1)}`, {
    'a-alt.json': { blocks: [{ type: 'image', src: 'https://example.com/harbour.png' }] },
    'b-link.json': { blocks: [linked('the guide', './missing.json')] },
    'c-alt.json': { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Tides.' }] }, { type: 'image', src: 'https://example.com/boats.png' }] },
  });

const tableRows = (text, head) => {
  const lines = text.split('\n');
  const at = lines.indexOf(head);
  assert.ok(at >= 0, text);
  const rows = [];
  for (const l of lines.slice(at + 2)) {
    if (!l.startsWith('|')) break;
    rows.push(l);
  }
  return rows;
};

test('check --github appends a summary with a count per check and a row per problem', async () => {
  const dir = three();
  const file = path.join(tmp, 'summary-three.md');
  const r = await call(['check', '--github', '--no-config', dir], { GITHUB_STEP_SUMMARY: file });
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, '');
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /^## portable-doc check: failed\n/);
  assert.deepEqual(tableRows(text, '| Check | Problems |'), ['| validate | 0 |', '| lint | 2 |', '| links | 1 |']);
  const rows = tableRows(text, '| File | Line | Check | Rule | Message |');
  assert.equal(rows.length, 3, text);
  assert.ok(rows.some((l) => l.includes('| lint | image-alt |') && l.includes('a-alt.json')), text);
  assert.ok(rows.some((l) => l.includes('| links | missing |') && l.includes('b-link.json')), text);
  // Each row names the line its block starts on, as --sarif finds it.
  for (const l of rows) assert.match(l, /\.json \| \d+ \|/);
  assert.doesNotMatch(text, /more problems?, not listed/);
});

test('a second run appends rather than overwrites', async () => {
  const dir = three();
  const file = path.join(tmp, 'summary-twice.md');
  fs.writeFileSync(file, '# Earlier step\n');
  await call(['check', '--github', '--no-config', dir], { GITHUB_STEP_SUMMARY: file });
  await call(['check', '--github', '--no-config', dir], { GITHUB_STEP_SUMMARY: file });
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.startsWith('# Earlier step\n'), text);
  assert.equal(text.split('## portable-doc check: failed').length - 1, 2, text);
});

test('unset or empty, no summary file is written and stdout is the same', async () => {
  const dir = three();
  const before = fs.readdirSync(tmp).length;
  const unset = await call(['check', '--github', '--no-config', dir], {});
  const empty = await call(['check', '--github', '--no-config', dir], { GITHUB_STEP_SUMMARY: '' });
  assert.equal(fs.readdirSync(tmp).length, before);
  assert.equal(unset.status, 1);
  assert.equal(empty.stdout, unset.stdout);
  const set = await call(['check', '--github', '--no-config', dir], { GITHUB_STEP_SUMMARY: path.join(tmp, 'summary-same.md') });
  assert.equal(set.stdout, unset.stdout);
});

test('a clean folder passes; only --github writes the summary', async () => {
  const dir = folder('clean', { 'ok.json': { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Tides turn twice a day.' }] }] } });
  const file = path.join(tmp, 'summary-clean.md');
  assert.equal((await call(['check', '--no-config', dir], { GITHUB_STEP_SUMMARY: file })).status, 0);
  assert.equal(fs.existsSync(file), false);
  assert.equal((await call(['check', '--github', '--no-config', dir], { GITHUB_STEP_SUMMARY: file })).status, 0);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /^## portable-doc check: passed\n/);
  assert.match(text, /Every check passed\./);
  assert.doesNotMatch(text, /\| File \|/);
});

test('a message holding | and backticks is escaped, and past the limit the rest are counted', () => {
  const problems = [
    { file: 'docs/a.json', check: 'lint', rule: 'terms', path: '/blocks/0', message: 'write `npm` | not `NPM`', line: 3, column: 1 },
    ...Array.from({ length: 3 }, (_, i) => ({ file: 'docs/b.json', check: 'validate', rule: 'unknown_block_type', path: `/blocks/${i}`, message: 'nope', line: i + 1, column: 1 })),
  ];
  const text = stepSummary(problems, ['validate', 'lint', 'links'], new Map(), false, 2);
  assert.ok(text.includes('| docs/a.json | 3 | lint | terms | /blocks/0: write \\`npm\\` \\| not \\`NPM\\` |'), text);
  assert.ok(text.includes('| validate | unknown_block_type |'), text);
  assert.equal(tableRows(text, '| File | Line | Check | Rule | Message |').length, 2, text);
  assert.match(text, /\n2 more problems, not listed\.\n/);
});
