// SPDX-License-Identifier: Apache-2.0
// Every number flag goes through numberFlag (shared.js), so each states its range once: a value
// inside it is taken and the run stays small, anything else (0, -1, 1.5, 1e9, NaN, Infinity, a word,
// nothing) is a usage error, exit 2, naming the flag and its range. The numeric flags come from each
// command's parser table and usage, so a new one fails here until it has a row. A taken value's
// run is timed in CPU time, as scripts/wall-clock.test.mjs asks.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { loadCommands } from './registry.js';
import { UsageError, numberFlag } from './shared.js';

const TRIED = ['0', '-1', '1.5', '1e9', 'NaN', 'Infinity', 'ten', ''];
// A usage placeholder that means a number: --depth N, --width <n>, --timeout <s>, --near percent.
const NUMBER = /^(?:N|n|<n>|<N>|<s>|percent)$/;
// Value flags whose usage reads as a number but that take a word too, each with why.
const NOT_NUMBERS = { 'format --indent': 'takes 2, 4 or tab', 'render --man-section': 'takes a man section, as 1 or 3p' };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'number-flags-'));
const doc = path.join(dir, 'a.json');
const other = path.join(dir, 'b.json');
fs.writeFileSync(doc, JSON.stringify({ blocks: [{ type: 'heading', level: 1, text: 'Guide' }, { type: 'heading', level: 2, text: 'Install' }, { type: 'paragraph', text: 'Run the tool once.' }] }));
fs.writeFileSync(other, JSON.stringify({ blocks: [{ type: 'paragraph', text: 'More words.' }] }));

// [command, flag, the other arguments it needs, min, max, a value it takes or null when a run never ends, integer]
const ROWS = [
  ['anchors', '--min-level', ['--unused', doc], 1, 6, '6'],
  ['check', '--max-words', ['--no-config', doc], 20, Infinity, '1000000'],
  ['excerpt', '--words', [doc], 1, 500, '500'],
  ['excerpt', '--chars', [doc], 20, 1000, '1000'],
  ['explain', '--max-errors', [doc], 1, 1000, '1000'],
  ['validate', '--max-errors', [doc], 1, 1000, '1000'],
  ['feed', '--limit', [dir, '--base-url', 'https://example.org/'], 1, Infinity, '1000000'],
  ['history', '--limit', [doc], 1, Infinity, '1000000'],
  ['links', '--timeout', ['--check', '--external', doc], 0.1, 600, '600', false],
  ['merge', '--level', ['--headings', doc, other], 1, 6, '6'],
  ['split', '--level', ['-o', path.join(dir, 'parts'), '--dry-run', doc], 1, 6, '6'],
  ['split', '--max-words', ['-o', path.join(dir, 'parts'), '--dry-run', doc], 1, 1000000, '1000000'],
  ['split', '--max-minutes', ['-o', path.join(dir, 'parts'), '--dry-run', doc], 1, 10000, '10000'],
  ['lint', '--max-words', ['--no-config', doc], 20, Infinity, '1000000'],
  ['lint', '--max-sentence-words', ['--no-config', doc], 10, Infinity, '1000000'],
  ['watch', '--max-words', ['--no-config', dir], 20, Infinity, null],
  ['outline', '--depth', [doc], 1, 6, '6'],
  ['toc', '--depth', [doc], 1, 6, '6'],
  ['tree', '--depth', [doc], 1, Infinity, '1000000'],
  ['preview', '--port', [doc], 0, 65535, null],
  ['render', '--width', ['--format', 'text', doc], 20, 1000, '1000'],
  ['render', '--heading-level', ['--format', 'slides', doc], 1, 6, '6'],
  ['render', '--max-words', ['--format', 'chunks', doc], 1, 100000, '100000'],
  ['search', '--limit', ['run', dir], 1, Infinity, '1000000'],
  ['stats', '--top', ['--no-config', doc], 1, Infinity, '1000000'],
  ['stats', '--near', ['--no-config', doc], 1, Infinity, '1000000'],
  ['words', '--min', [doc], 1, Infinity, '1000000'],
];

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const started = process.cpuUsage();
  r.status = await main(args, io);
  const { user, system } = process.cpuUsage(started);
  r.cpu = user + system;
  return r;
}

const plain = (integer) => (integer ? /^[0-9]+$/ : /^[0-9]+(?:\.[0-9]+)?$/);
const range = (flag, min, max, integer) => `${flag} takes ${integer ? 'a whole number' : 'a number of seconds'} from ${min}${max === Infinity ? '' : ` to ${max}`}`;

test('the numeric flags each command parses are the ones this test has rows for', async () => {
  const found = [];
  for (const c of (await loadCommands()).values()) {
    for (const [flag, spec] of Object.entries(c.flags)) {
      if (!spec.endsWith('=')) continue;
      const placeholders = [...c.usage.matchAll(new RegExp(`(?<![\\w-])${flag}[ =](<[^>]+>|[A-Za-z]+)`, 'g'))].map((m) => m[1]);
      if (placeholders.some((p) => NUMBER.test(p))) found.push(`${c.name} ${flag}`);
    }
  }
  const rows = [...ROWS.map(([command, flag]) => `${command} ${flag}`), ...Object.keys(NOT_NUMBERS)];
  assert.deepEqual(found.sort(), rows.sort());
});

test('every numeric flag refuses what is outside its range with exit 2 naming the range, and takes what is inside it in under a second of CPU', async () => {
  const problems = [];
  for (const [command, flag, rest, min, max, ok, integer = true] of ROWS) {
    for (const value of TRIED) {
      const args = [command, `${flag}=${value}`, ...rest];
      const inside = plain(integer).test(value) && Number(value) >= min && Number(value) <= max;
      if (inside && ok === null) continue;
      const r = await call(args);
      const want = value === '' ? `${flag} needs a value` : `${range(flag, min, max, integer)}, not "${value}"`;
      if (inside && r.stderr.includes(range(flag, min, max, integer))) problems.push(`${args.join(' ')}: refused a value inside the range: ${r.stderr.split('\n')[0]}`);
      if (!inside && (r.status !== 2 || !r.stderr.includes(want))) problems.push(`${args.join(' ')}: exit ${r.status}, wanted 2 and "${want}"; got ${r.stderr.split('\n')[0]}`);
    }
    if (ok === null) continue;
    const r = await call([command, `${flag}=${ok}`, ...rest]);
    if (r.stderr.includes(range(flag, min, max, integer))) problems.push(`${command} ${flag}=${ok}: refused its own top value`);
    withinBudget(1000, r.cpu, `${command} ${flag}=${ok} on a three-block doc`);
  }
  assert.deepEqual(problems, []);
});

test('render --width 1e9 and a width past 1000 are refused before anything is drawn', async () => {
  for (const width of ['1e9', '1000000000', '1001']) {
    const r = await call(['render', '--format', 'text', `--width=${width}`, doc]);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, new RegExp(`--width takes a whole number from 20 to 1000, not "${width}"`));
  }
});

test('numberFlag: the fallback when not given, the number when in range, else a UsageError with the range', () => {
  assert.equal(numberFlag('--n', undefined, { min: 1, fallback: 7 }), 7);
  assert.equal(numberFlag('--n', '07', { min: 1, max: 9 }), 7);
  assert.equal(numberFlag('--s', '0.5', { min: 0.1, max: 2, integer: false }), 0.5);
  for (const bad of ['0', '10', '-1', '1.5', '1e1', 'NaN', 'Infinity', ' 3', '0x3']) {
    assert.throws(() => numberFlag('--n', bad, { min: 1, max: 9 }), (e) => e instanceof UsageError && e.message === `--n takes a whole number from 1 to 9, not "${bad}"`, bad);
  }
  assert.throws(() => numberFlag('--s', '0', { min: 0.1, max: 2, integer: false, unit: 'seconds' }), { message: '--s takes a number of seconds from 0.1 to 2, not "0"' });
});
