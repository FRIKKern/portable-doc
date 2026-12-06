// SPDX-License-Identifier: Apache-2.0
// Every numeric flag of every command goes through shared.js number(), its range stated once: a value
// in range is taken and the run stays small, anything else (0, -1, 1.5, 1e9, NaN, Infinity, a word,
// nothing) is a usage error with exit 2 naming the flag and its range. So --width 1e9 never allocates.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { loadCommands } from './registry.js';
import { number } from './shared.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'number-flags-'));
const doc = JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Boats' }, { type: 'paragraph', text: 'A small boat on the water.' }] });
const file = path.join(dir, 'boats.json');
fs.writeFileSync(file, doc);
const out = path.join(dir, 'parts');
const outline = path.join(dir, 'plan.txt');
fs.writeFileSync(outline, 'Plan\nGoals\n');

// Each numeric flag: the command, the flag, the other arguments it needs to reach the check, and its
// range as the command states it. `long`: an accepted value starts a server or watcher, so only refusals run.
const ROWS = [
  ['accessibility', '--min', [dir], { min: 0, max: 100 }],
  ['badge', '--ok', [file, '--metric', 'problems'], { min: 0 }],
  ['badge', '--warn', [file, '--metric', 'problems'], { min: 0 }],
  ['anchors', '--min-level', [dir, '--unused'], { max: 6 }],
  ['cards', '--depth', [dir, '--check'], { max: 10 }],
  ['check', '--max-words', [file, '--no-config'], { min: 20 }],
  ['check', '--max-warnings', [file, '--no-config'], { min: 0 }],
  ['check', '--annotation-limit', [file, '--no-config', '--github'], { max: 50 }],
  ['excerpt', '--words', [file], { max: 500 }],
  ['excerpt', '--chars', [file], { min: 20, max: 1000 }],
  ['meta', '--sentences', [file, '--suggest-summary'], { max: 10 }],
  ['explain', '--max-errors', [file], { max: 1000 }],
  ['format', '--headings', [file, '--check'], { max: 6 }],
  ['format', '--sort-sections', [file, '--check'], { max: 6 }],
  ['feed', '--limit', [dir, '--base-url', 'https://example.org/', '-o', path.join(dir, 'feed.xml')], {}],
  ['graph', '--max-depth', [dir, '--from', 'boats.json'], {}],
  ['history', '--limit', [file], {}],
  ['links', '--timeout', [file, '--check', '--external'], { min: 0.1, max: 600, integer: false }],
  ['links', '--top', [file, '--by-domain'], {}],
  ['lint', '--max-words', [file, '--no-config'], { min: 20 }],
  ['lint', '--max-sentence-words', [file, '--no-config'], { min: 10 }],
  ['lint', '--max', [dir, '--suggest-config', '--no-config'], { min: 0, max: 1000 }],
  ['lint', '--max-warnings', [file, '--no-config'], { min: 0 }],
  ['merge', '--level', [file, file, '--headings'], { max: 6 }],
  ['merge', '--depth', [file, file, '--toc'], { max: 6 }],
  ['merge-file', '--marker-size', [file, file, file, '-o', path.join(dir, 'merged.json')], { max: 100 }],
  ['new', '--level', ['--outline', outline], { max: 6 }],
  ['outline', '--depth', [file], { max: 6 }],
  ['preview', '--port', [file], { min: 0, max: 65535, long: true }],
  ['related', '--top', [dir], { max: 10 }],
  ['duplicates', '--min-words', [dir], { min: 3, max: 1000 }],
  ['duplicates', '--similarity', [dir], { min: 0.5, max: 1, integer: false }],
  ['render', '--width', [file, '--format', 'text'], { min: 20, max: 1000 }],
  ['rename', '--width', [dir, '--number', '--root', dir, '--dry-run'], { max: 6 }],
  ['render', '--heading-level', [file, '--format', 'slides'], { max: 6 }],
  ['render', '--break-level', [file, '--format', 'html', '--standalone', '--print'], { max: 6 }],
  ['render', '--collapsible', [file, '--format', 'html', '--standalone'], { max: 6 }],
  ['render', '--wrap', [file], { min: 0, max: 200 }],
  ['render', '--max-words', [file, '--format', 'chunks'], { max: 100000 }],
  ['render', '--limit', [file, '--format', 'thread'], { min: 100, max: 100000 }],
  ['search', '--limit', ['boat', dir], {}],
  ['search', '--port', [dir, '--serve'], { min: 0, max: 65535, long: true }],
  ['split', '--level', [file, '-o', out, '--dry-run'], { max: 6 }],
  ['split', '--max-words', [file, '-o', out, '--dry-run'], { max: 999999999 }],
  ['split', '--max-minutes', [file, '-o', out, '--dry-run'], { max: 999999999 }],
  ['stats', '--top', [file], {}],
  ['stats', '--near', [file, '--no-config'], {}],
  ['stats', '--depth', [file, '--by', 'folder'], {}],
  ['toc', '--depth', [file], { max: 6 }],
  ['tags', '--top', [dir, '--suggest'], { max: 10 }],
  ['tags', '--min-score', [dir, '--suggest'], { min: 0, max: 1, integer: false }],
  ['tree', '--depth', [file], {}],
  ['validate', '--max-errors', [file], { max: 1000 }],
  ['watch', '--max-words', [dir, '--no-config'], { min: 20, long: true }],
  ['words', '--min', [dir], {}],
  ['words', '--top', [dir], { max: 500 }],
].map(([command, flag, args, { min = 1, max = Infinity, integer = true, long = false }]) => ({ command, flag, args, min, max, integer, long }));

// Value flags whose usage shows a number (N, <n>, n, <s>, percent) but are not numbers to range, each with why.
const NOT_RANGED = { 'format --indent': 'takes 2, 4 or tab, a choice of three', 'render --man-section': 'a man section such as 1 or 3p, a word' };

const BAD = ['0', '-1', '1.5', '1e9', 'NaN', 'Infinity', 'ten', ''];
const inRange = (row, v) => (row.integer ? /^[0-9]+$/ : /^[0-9]+(?:\.[0-9]+)?$/).test(v) && Number(v) >= row.min && Number(v) <= row.max;
const range = (row) => `${row.integer ? 'a whole number' : 'a number'} from ${row.min}${row.max === Infinity ? '' : ` to ${row.max}`}`;

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => doc, stdinIsTTY: false };
  const started = process.cpuUsage();
  r.status = await main(args, io);
  const { user, system } = process.cpuUsage(started);
  r.cpu = user + system;
  return r;
}

test('every flag a usage shows taking a number has a row here, and every row a flag its command takes', async () => {
  const commands = await loadCommands();
  const named = new Set(ROWS.map((r) => `${r.command} ${r.flag}`));
  const missing = [];
  for (const c of commands.values()) {
    for (const [flag, spec] of Object.entries(c.flags)) {
      if (!spec.endsWith('=') || !new RegExp(`(?<![\\w-])${flag}[ =](?:<n>|<s>|(?:N|n|percent)\\b)`).test(c.usage)) continue;
      if (!named.has(`${c.name} ${flag}`) && !Object.hasOwn(NOT_RANGED, `${c.name} ${flag}`)) missing.push(`${c.name} ${flag}`);
    }
  }
  assert.deepEqual(missing, []);
  for (const r of ROWS) assert.ok(commands.get(r.command)?.flags[r.flag]?.endsWith('='), `${r.command} takes no ${r.flag} with a value`);
});

test('every numeric flag refuses 0, -1, 1.5, 1e9, NaN, Infinity, a word and nothing, unless in its range, with exit 2 naming the range', async () => {
  for (const row of ROWS) {
    const values = [...BAD, ...(row.max === Infinity ? [] : [String(row.max + 1)]), ...(row.min > 1 ? [String(row.min - 1)] : [])];
    for (const v of values) {
      if (inRange(row, v)) continue;
      const r = await call([row.command, ...row.args, `${row.flag}=${v}`]);
      const what = `${row.command} ${row.flag}=${v}`;
      assert.equal(r.status, 2, `${what}: ${r.stderr}`);
      assert.equal(r.stdout, '', what);
      // An empty value never reaches the command: the parser says the flag needs one.
      const words = v === '' ? `${row.flag} needs a value` : `${row.flag} takes ${range(row)}, not "${v}"`;
      assert.ok(r.stderr.includes(words), `${what}: wanted "${words}", got ${r.stderr}`);
    }
  }
});

test('a value in range is taken, and the largest finishes within a second on a small doc', async () => {
  for (const row of ROWS.filter((r) => !r.long)) {
    // The smallest warms the command's imports; the largest (1000000000 when there is no top) is timed.
    for (const v of [String(row.min), row.max === Infinity ? '1000000000' : String(row.max)]) {
      const r = await call([row.command, ...row.args, `${row.flag}=${v}`]);
      assert.ok(!r.stderr.includes(`${row.flag} takes`), `${row.command} ${row.flag}=${v}: ${r.stderr}`);
      if (v !== String(row.min)) withinBudget(1000, r.cpu, `${row.command} ${row.flag}=${v}`);
    }
  }
});

test('number() reads plain digits only and states its range', () => {
  assert.equal(number('--n', undefined, { fallback: 7 }), 7);
  assert.equal(number('--n', '12', { max: 20 }), 12);
  assert.equal(number('--n', '0.5', { min: 0.1, integer: false }), 0.5);
  for (const v of ['1e3', '0x10', ' 5', '5 ', '+5', '-0', '21']) assert.throws(() => number('--n', v, { max: 20 }), { message: `--n takes a whole number from 1 to 20, not "${v}"` });
  assert.throws(() => number('--width', '1e9', { min: 20, max: 1000 }), /--width takes a whole number from 20 to 1000, not "1e9"/);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
