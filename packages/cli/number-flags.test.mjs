// SPDX-License-Identifier: Apache-2.0
// Every number flag of every command is read by shared.js numberFlag, its range stated once: each
// gets 0, -1, 1.5, 1e9, NaN, Infinity, a word, an empty value and its range's edges, and either takes
// a value in its range (a run on a small doc that ends within a second) or refuses it with exit 2,
// naming the flag and its range. A number flag is found in each command's usage by its placeholder
// (n, N, <n>, <s>, percent), so a new one needs its row here.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { loadCommands } from './registry.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'number-flags-'));
const DOC = { title: 'Tides', blocks: [{ type: 'heading', level: 1, text: 'Tides' }, { type: 'heading', level: 2, text: 'High water' }, { type: 'paragraph', text: 'The tide turns twice a day, so check the table before you walk out.' }] };
const A = path.join(tmp, 'a.json');
const B = path.join(tmp, 'b.json');
const DIR = path.join(tmp, 'docs');
const OUT = path.join(tmp, 'parts');
fs.writeFileSync(A, JSON.stringify(DOC));
fs.writeFileSync(B, JSON.stringify({ title: 'Ebb', blocks: [{ type: 'paragraph', text: 'Low water comes six hours later.' }] }));
fs.mkdirSync(DIR);
fs.writeFileSync(path.join(DIR, 'tides.json'), JSON.stringify(DOC));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => JSON.stringify(DOC), stdinIsTTY: false };
  const start = Date.now();
  r.status = await main(args, io);
  r.ms = Date.now() - start;
  return r;
}

// [command, flag, { min, max, whole }, the arguments that reach the flag's check, a value in range to run, or why none runs].
const ROWS = [
  ['anchors', '--min-level', { min: 1, max: 6 }, [A, '--unused'], '2'],
  ['check', '--max-words', { min: 20 }, [A], '40'],
  ['excerpt', '--words', { min: 1, max: 500 }, [A], '5'],
  ['excerpt', '--chars', { min: 20, max: 1000 }, [A], '40'],
  ['explain', '--max-errors', { min: 1, max: 1000 }, [A], '3'],
  ['feed', '--limit', { min: 1 }, [DIR, '--base-url', 'https://example.org/'], '1'],
  ['history', '--limit', { min: 1 }, [A], { none: 'it reads git history the temporary folder has not' }],
  ['links', '--timeout', { min: 0.1, max: 600, whole: false }, [A, '--check', '--external'], '5'],
  ['lint', '--max-words', { min: 20 }, [A], '40'],
  ['lint', '--max-sentence-words', { min: 10 }, [A], '20'],
  ['merge', '--level', { min: 1, max: 6 }, [A, B, '--headings'], '2'],
  ['outline', '--depth', { min: 1, max: 6 }, [A], '2'],
  ['preview', '--port', { min: 0, max: 65535 }, [A], { none: 'it serves the doc until stopped' }],
  ['render', '--width', { min: 20, max: 1000 }, [A, '--format', 'text'], '72'],
  ['render', '--heading-level', { min: 1, max: 6 }, [A, '--format', 'slides'], { none: 'slides need the React build' }],
  ['render', '--max-words', { min: 1, max: 100000 }, [A, '--format', 'chunks'], '50'],
  ['search', '--limit', { min: 1 }, ['tide', A], '1'],
  ['split', '--level', { min: 1, max: 6 }, [A, '-o', OUT, '--dry-run'], '2'],
  ['split', '--max-words', { min: 1, max: 999999999 }, [A, '-o', OUT, '--dry-run'], '50'],
  ['split', '--max-minutes', { min: 1, max: 999999999 }, [A, '-o', OUT, '--dry-run'], '1'],
  ['stats', '--top', { min: 1 }, [A], '1'],
  ['stats', '--near', { min: 1 }, [A], { none: 'it needs a budget in portable-doc.json' }],
  ['toc', '--depth', { min: 1, max: 6 }, [A], '2'],
  ['tree', '--depth', { min: 1 }, [A], '2'],
  ['validate', '--max-errors', { min: 1, max: 1000 }, [A], '3'],
  ['watch', '--max-words', { min: 20 }, [DIR], { none: 'it watches the folder until stopped' }],
  ['words', '--min', { min: 1 }, [A], '1'],
];

// Flags whose usage placeholder looks like a number but whose value is a choice, each with why.
const NOT_NUMBERS = {
  'format --indent': 'a choice of 2, 4 or tab, refused by name in format-indent.js',
  'render --man-section': 'a man section name such as 1 or 3p',
};

const PLACEHOLDER = (flag) => new RegExp(`(?<![\\w-])${flag}[ =](?:<n>|<N>|<s>|N|n|percent)(?![\\w-])`);
const PROBES = ['0', '-1', '1.5', '1e9', 'NaN', 'Infinity', 'ten', '0x10', ' 5'];
const fits = (v, { min, max = Infinity, whole = true }) => (whole ? /^[0-9]+$/ : /^[0-9]+(?:\.[0-9]+)?$/).test(v) && Number(v) >= min && Number(v) <= max;
const range = ({ min, max = Infinity, whole = true }) => `${whole ? 'a whole number' : 'a number'} from ${min}${max === Infinity ? '' : ` to ${max}`}`;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('every number flag in a usage has a row, and each row names a flag its parser takes', async () => {
  const commands = await loadCommands();
  const found = [];
  for (const c of commands.values()) {
    for (const [flag, spec] of Object.entries(c.flags)) if (flag.startsWith('--') && spec.endsWith('=') && PLACEHOLDER(flag).test(c.usage)) found.push(`${c.name} ${flag}`);
  }
  const rows = ROWS.map(([name, flag]) => `${name} ${flag}`);
  assert.ok(found.length >= 25, `only ${found.length} number flags found: is the usage read at all?`);
  assert.deepEqual(found.filter((k) => !Object.hasOwn(NOT_NUMBERS, k)).sort(), rows.slice().sort());
  for (const key of Object.keys(NOT_NUMBERS)) assert.ok(found.includes(key), `${key} is in NOT_NUMBERS but no usage names it as a number; drop it`);
});

test('each number flag refuses what is out of its range or not a plain number, with exit 2 naming the flag and range', async () => {
  for (const [name, flag, r, args] of ROWS) {
    const edges = [...(r.max === undefined ? [] : [String(r.max + 1)]), ...((r.whole ?? true) && r.min > 0 ? [String(r.min - 1)] : [])];
    for (const value of [...PROBES, ...edges].filter((v) => !fits(v, r))) {
      const got = await call([name, ...args, `${flag}=${value}`]);
      const what = `${name} ${flag}=${value}`;
      assert.equal(got.status, 2, `${what}: exit ${got.status}, ${got.stderr}`);
      assert.match(got.stderr, new RegExp(`${escape(flag)} takes ${range(r)}, not "${escape(value)}"`), what);
    }
    const empty = await call([name, ...args, `${flag}=`]);
    assert.equal(empty.status, 2, `${name} ${flag}=`);
    assert.match(empty.stderr, new RegExp(`${escape(flag)} needs a value`));
  }
});

test('each number flag takes a value in its range, and the run on a small doc ends within a second', async () => {
  for (const [name, flag, , args, ok] of ROWS) {
    if (typeof ok !== 'string') continue;
    const got = await call([name, ...args, `${flag}=${ok}`]);
    const what = `${name} ${flag}=${ok}`;
    assert.ok(got.status === 0 || got.status === 1, `${what}: exit ${got.status}, ${got.stderr}`);
    assert.doesNotMatch(got.stderr, new RegExp(escape(flag)), what);
    assert.ok(got.ms < 1000, `${what} took ${got.ms} ms`);
  }
});

test('render --width 1e9 and 1000000000 are refused before any text is laid out', async () => {
  for (const width of ['1e9', '1000000000']) {
    const got = await call(['render', A, '--format', 'text', '--width', width]);
    assert.deepEqual({ status: got.status, stdout: got.stdout }, { status: 2, stdout: '' });
    assert.match(got.stderr, new RegExp(`--width takes a whole number from 20 to 1000, not "${width}"`));
  }
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
