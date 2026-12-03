// SPDX-License-Identifier: Apache-2.0
// Every number flag of every command takes a value in its stated range or refuses it with exit 2,
// naming the flag and the range. Each command exports its ranges as `ranges`, which numberFlag in
// shared.js reads; a value flag whose help shows a number (N, n, <n>, <s>, percent) needs a row.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { loadCommands } from './registry.js';
import { rangeWords } from './shared.js';

// Value flags whose help shows a number placeholder but that take no range, each with why.
const NOT_RANGES = { 'format --indent': '2, 4 or tab: a choice of three, not a range', 'render --man-section': 'a man section such as 1 or 3p, not only a number' };
// Commands that run until stopped once their flags pass: only their refusals are run here.
const RUNS_UNTIL_STOPPED = new Set(['preview', 'watch']);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'number-flags-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const doc = { blocks: [{ type: 'heading', level: 2, id: 'harbour', text: 'Harbour notes' }, { type: 'paragraph', text: 'The harbour tide turns at noon.' }] };
const folder = path.join(dir, 'docs');
fs.mkdirSync(folder);
for (const name of ['a.json', 'b.json']) fs.writeFileSync(path.join(folder, name), JSON.stringify({ ...doc, date: '2026-01-02' }));
const [a, b] = ['a.json', 'b.json'].map((name) => path.join(folder, name));
fs.writeFileSync(path.join(dir, 'note.md'), '# Harbour notes\n\nThe tide turns at noon.\n');

// What each command needs besides the flag to reach its number check; the doc comes on stdin too.
const CONTEXT = {
  validate: [a, '--no-config'], explain: [a], history: [a], preview: [a], outline: [a], toc: [a], tree: [], words: [a], excerpt: [a],
  render: { '--width': ['--format', 'text', a], '--heading-level': ['--format', 'slides', a], '--max-words': ['--format', 'chunks', a] },
  convert: [path.join(dir, 'note.md'), path.join(dir, 'note.txt'), '--force'], anchors: ['--unused', a], stats: [a, '--no-config'],
  search: ['harbour', folder], feed: [folder, '--base-url', 'https://example.org/'], links: ['--check', '--external', a],
  lint: [a, '--no-config'], check: [a, '--no-config'], watch: [folder, '--no-config'], split: ['-o', path.join(dir, 'parts'), '--dry-run'], merge: ['--headings', a, b],
};

const commands = [...(await loadCommands()).values()];
const ranged = commands.flatMap((c) => Object.entries(c.ranges ?? {}).map(([flag, range]) => ({ c, flag, range })));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => JSON.stringify(doc), stdinIsTTY: false };
  const cpu = process.cpuUsage();
  r.status = await main(args, io);
  r.cpu = process.cpuUsage(cpu);
  return r;
}

/** The values to try: words, signs, fractions, exponents, the edges of the range and one past each. */
function tries({ min, max = Infinity }) {
  const edges = [min, min - 1, ...(max === Infinity ? [] : [max, max + 1])].map(String);
  return [...new Set(['0', '-1', '1.5', '1e9', '1000000000', 'NaN', 'Infinity', 'ten', ' 5', '0x10', ...edges])];
}

const fits = ({ min, max = Infinity, fraction }, value) => (fraction ? /^[0-9]+(?:\.[0-9]+)?$/ : /^[0-9]+$/).test(value) && Number(value) >= min && Number(value) <= max;

test('every value flag whose help shows a number has a range row, and every row is a flag the parser takes', () => {
  const missing = [];
  for (const c of commands) {
    for (const [flag, spec] of Object.entries(c.flags)) {
      const number = spec.endsWith('=') && new RegExp(`${flag}[ =](?:N|n|<n>|<s>|percent)(?![\\w-])`).test(c.usage);
      if (number && !Object.hasOwn(c.ranges ?? {}, flag) && !Object.hasOwn(NOT_RANGES, `${c.name} ${flag}`)) missing.push(`${c.name} ${flag}`);
    }
    for (const flag of Object.keys(c.ranges ?? {})) assert.ok(c.flags[flag]?.endsWith('='), `${c.name}: ranges names ${flag}, which its parser does not take with a value`);
  }
  assert.deepEqual(missing, []);
  assert.ok(ranged.length >= 25, `only ${ranged.length} number flags found`);
});

test('each number flag refuses what is outside its range with exit 2 naming the range, and takes what is inside', async () => {
  const problems = [];
  for (const { c, flag, range } of ranged) {
    const context = Array.isArray(CONTEXT[c.name]) ? CONTEXT[c.name] : CONTEXT[c.name]?.[flag];
    assert.ok(context, `${c.name} ${flag}: no CONTEXT row to run it with`);
    const words = `${flag} ${rangeWords(range)}`;
    // Warm up first, so the budget below counts the run and not loading the command's writers.
    if (!RUNS_UNTIL_STOPPED.has(c.name)) await call([c.name, ...context]);
    const empty = await call([c.name, `${flag}=`, ...context]);
    if (empty.status !== 2 || !empty.stderr.includes(`${flag} needs a value`)) problems.push(`${c.name} ${flag}= exited ${empty.status}: ${empty.stderr.split('\n')[0]}`);
    for (const value of tries(range)) {
      const fit = fits(range, value);
      if (fit && RUNS_UNTIL_STOPPED.has(c.name)) continue;
      const r = await call([c.name, `${flag}=${value}`, ...context]);
      const said = r.stderr.includes(`${words}, not "${value}"`);
      if (!fit && (r.status !== 2 || !said)) problems.push(`${c.name} ${flag}=${value} exited ${r.status}, not 2 with "${words}": ${r.stderr.split('\n')[0]}`);
      if (fit && r.stderr.includes(words)) problems.push(`${c.name} ${flag}=${value} is in range but refused: ${r.stderr.split('\n')[0]}`);
      if (fit) withinBudget(1000, r.cpu.user + r.cpu.system, `${c.name} ${flag}=${value}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('render --width 1e9 is refused before any text is wrapped, as is links --timeout past an hour', async () => {
  const wide = await call(['render', '--format', 'text', '--width', '1000000000']);
  assert.equal(wide.status, 2);
  assert.match(wide.stderr, /--width must be a whole number from 20 to 1000, not "1000000000"/);
  assert.equal(wide.stdout, '');
  const slow = await call(['links', '--check', '--external', '--timeout', '1e9', a]);
  assert.equal(slow.status, 2);
  assert.match(slow.stderr, /--timeout takes a number from 0\.1 to 3600, not "1e9"/);
});
