// SPDX-License-Identifier: Apache-2.0
// Every number flag refuses what it cannot use. Each command's number flags (the ones its usage
// gives a number, as --depth N, --width <n>, --timeout <s> or --near percent) are fed 0, -1, 1.5,
// 1e9, NaN, Infinity, a word and an empty value, run in-process on a small doc: a value in the
// flag's stated range runs within a second of CPU, any other is exit 2 naming the flag and its
// range. NaN read as "no limit", -1 as a huge loop or 1e9 as a buffer to allocate cannot pass.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { loadCommands } from './registry.js';
import { UsageError, numberFlag, rangeWords } from './shared.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'number-flags-'));
const DOC = path.join(dir, 'guide.json');
const OTHER = path.join(dir, 'more.json');
const PARTS = path.join(dir, 'parts');
const para = (text) => ({ type: 'paragraph', text });
fs.writeFileSync(DOC, JSON.stringify({ title: 'Guide', blocks: [{ type: 'heading', level: 1, text: 'Guide' }, para('A harbour guide for the first day.'), { type: 'heading', level: 2, text: 'Install' }, para('Install it once. Then run it in the harbour.'), { type: 'heading', level: 3, text: 'Check' }, para('Check the harbour again.')] }));
fs.writeFileSync(OTHER, JSON.stringify({ title: 'More', blocks: [{ type: 'heading', level: 2, text: 'More' }, para('More words.')] }));

// Each command's number flags: the args that reach the flag's check, and its range (min, max when
// there is one, whole false for a number that may have a fraction). `serves` marks a command that
// runs until stopped, so a value it takes is not run; its refusals still are.
const NUMBERS = {
  anchors: { args: ['--unused', DOC], flags: { '--min-level': { min: 1, max: 6 } } },
  check: { args: ['--no-config', DOC], flags: { '--max-words': { min: 20 } } },
  excerpt: { args: [DOC], flags: { '--words': { min: 1, max: 500 }, '--chars': { min: 20, max: 1000 } } },
  explain: { args: [DOC], flags: { '--max-errors': { min: 1, max: 1000 } } },
  feed: { args: [dir, '--base-url', 'https://example.org/'], flags: { '--limit': { min: 1 } } },
  history: { args: [DOC], flags: { '--limit': { min: 1 } } },
  links: { args: ['--check', '--external', DOC], flags: { '--timeout': { min: 0.1, max: 600, whole: false } } },
  lint: { args: ['--no-config', DOC], flags: { '--max-words': { min: 20 }, '--max-sentence-words': { min: 10 } } },
  merge: { args: ['--headings', DOC, OTHER], flags: { '--level': { min: 1, max: 6 } } },
  outline: { args: [DOC], flags: { '--depth': { min: 1, max: 6 } } },
  preview: { args: [DOC], serves: true, flags: { '--port': { min: 0, max: 65535 } } },
  render: {
    args: [DOC],
    flags: { '--width': { min: 20, max: 1000, with: ['--format', 'text'] }, '--heading-level': { min: 1, max: 6, with: ['--format', 'slides'] }, '--max-words': { min: 1, max: 100000, with: ['--format', 'chunks'] } },
  },
  search: { args: ['harbour', DOC], flags: { '--limit': { min: 1 } } },
  split: { args: [DOC, '-o', PARTS, '--dry-run'], flags: { '--level': { min: 1, max: 6 }, '--max-words': { min: 1, max: 999999999 }, '--max-minutes': { min: 1, max: 999999999 } } },
  stats: { args: ['--no-config', DOC], flags: { '--top': { min: 1 }, '--near': { min: 1 } } },
  toc: { args: [DOC], flags: { '--depth': { min: 1, max: 6 } } },
  tree: { args: [DOC], flags: { '--depth': { min: 1 } } },
  validate: { args: ['--no-config', DOC], flags: { '--max-errors': { min: 1, max: 1000 } } },
  watch: { args: ['--no-config', dir], serves: true, flags: { '--max-words': { min: 20 } } },
  words: { args: [DOC], flags: { '--min': { min: 1 } } },
};

// Flags whose usage gives a number placeholder but whose value is one of a few words, each with
// its refusal and a value it takes: they refuse every probe below as well.
const CHOICES = {
  format: { args: [DOC], flags: { '--indent': { refusal: /^--indent takes 2, 4 or tab, not /, takes: '4' } } },
  render: { args: ['--format', 'man', DOC], flags: { '--man-section': { refusal: /^--man-section must be 1 to 9, as 1 or 3p, not /, takes: '3p' } } },
};

const PROBES = ['0', '-1', '1.5', '1e9', 'NaN', 'Infinity', 'ten', ''];
const NUMBER_PLACEHOLDER = /(--[a-z][a-z-]*)[ =](?:N|n|<n>|<s>|percent)(?![\w>-])/g;
const MOST = Number.MAX_SAFE_INTEGER;

/** Whether `value`, as typed, is in the range: the spec, written out apart from the helper. */
const fits = (value, { min, max = MOST, whole = true }) => (whole ? /^[0-9]+$/ : /^[0-9]+(?:\.[0-9]+)?$/).test(value) && Number(value) >= min && Number(value) <= max;

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, fetch: async () => { throw new Error('no network in this test'); } };
  // CPU time, not the wall clock (scripts/lib/cpu-budget.mjs says why).
  const started = process.cpuUsage();
  r.status = await main(args, io);
  const { user, system } = process.cpuUsage(started);
  r.cpuMs = (user + system) / 1000;
  r.first = r.stderr.split('\n')[0];
  return r;
}

test('every flag whose usage gives it a number is in this test, and in its command\'s parser table', async () => {
  const commands = await loadCommands();
  const problems = [];
  for (const c of commands.values()) {
    const named = new Set([...c.usage.matchAll(NUMBER_PLACEHOLDER)].map((m) => m[1]));
    const listed = new Set([...Object.keys(NUMBERS[c.name]?.flags ?? {}), ...Object.keys(CHOICES[c.name]?.flags ?? {})]);
    for (const flag of named) if (!listed.has(flag)) problems.push(`${c.name} ${flag}: its usage gives it a number; add it to NUMBERS with its range`);
    for (const flag of listed) if (!Object.hasOwn(c.flags, flag)) problems.push(`${c.name} ${flag}: listed here, but the parser does not take it`);
  }
  for (const name of new Set([...Object.keys(NUMBERS), ...Object.keys(CHOICES)])) if (!commands.has(name)) problems.push(`${name}: no such command`);
  assert.deepEqual(problems, []);
});

test('each number flag takes a value in its range within a second, and refuses any other with exit 2 naming the flag and its range', async () => {
  const problems = [];
  for (const [name, { args, serves, flags }] of Object.entries(NUMBERS)) {
    for (const [flag, range] of Object.entries(flags)) {
      const base = [name, ...(range.with ?? []), ...args];
      const max = range.max ?? MOST;
      const values = [...PROBES, String(range.min), String(max), String(max + 1), ...(range.min >= 1 ? [String(range.min - 1)] : [])];
      // One untimed run first, so the timed ones do not count the command's first import.
      if (!serves) await call([...base, `${flag}=${range.min}`]);
      for (const value of values) {
        const at = `${name} ${flag}=${value}`;
        if (value !== '' && fits(value, range)) {
          if (serves) continue;
          const r = await call([...base, `${flag}=${value}`]);
          // Taken: no range refusal. Another refusal (stats --near with no budget) is not this flag's range.
          if (r.first.startsWith(`portable-doc ${name}: ${flag} takes `) || r.first.startsWith(`portable-doc ${name}: ${flag} needs a value`)) problems.push(`${at}: in range, refused: ${r.first}`);
          if (r.cpuMs >= 1000) problems.push(`${at}: took ${Math.round(r.cpuMs)} ms of CPU on a six-block doc`);
          continue;
        }
        const r = await call([...base, `${flag}=${value}`]);
        const want = value === '' ? `portable-doc ${name}: ${flag} needs a value` : `portable-doc ${name}: ${flag} takes ${rangeWords(range)}, not "${value}"`;
        if (r.status !== 2) problems.push(`${at}: exit ${r.status}, not 2`);
        if (r.first !== want) problems.push(`${at}: said ${JSON.stringify(r.first)}, not ${JSON.stringify(want)}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('a flag that takes one of a few words refuses every number probe with exit 2, and takes its word', async () => {
  const problems = [];
  for (const [name, { args, flags }] of Object.entries(CHOICES)) {
    for (const [flag, { refusal, takes }] of Object.entries(flags)) {
      for (const value of PROBES) {
        const r = await call([name, ...args, `${flag}=${value}`]);
        const said = r.first.replace(`portable-doc ${name}: `, '');
        if (r.status !== 2) problems.push(`${name} ${flag}=${value}: exit ${r.status}, not 2`);
        if (!(value === '' ? said === `${flag} needs a value` : refusal.test(said))) problems.push(`${name} ${flag}=${value}: said ${JSON.stringify(r.first)}`);
      }
      const r = await call([name, ...args, `${flag}=${takes}`]);
      if (r.first.startsWith(`portable-doc ${name}: ${flag} `)) problems.push(`${name} ${flag}=${takes}: refused: ${r.first}`);
    }
  }
  assert.deepEqual(problems, []);
});

test('render --width 1e9 is refused before any text is laid out', async () => {
  const r = await call(['render', '--format', 'text', DOC, '--width', '1e9']);
  assert.deepEqual({ status: r.status, stdout: r.stdout, first: r.first }, { status: 2, stdout: '', first: 'portable-doc render: --width takes a whole number from 20 to 1000, not "1e9"' });
});

test('numberFlag reads digits in range, a fraction only when asked, and states the range in its refusal', () => {
  assert.equal(numberFlag('--depth', undefined, { min: 1 }), undefined);
  assert.equal(numberFlag('--depth', '6', { min: 1, max: 6 }), 6);
  assert.equal(numberFlag('--timeout', '2.5', { min: 0.1, max: 600, whole: false }), 2.5);
  for (const value of ['7', '0', '-1', '1.5', '1e9', 'NaN', 'Infinity', 'ten', ' 3', '0x3', '9'.repeat(20)]) {
    assert.throws(() => numberFlag('--depth', value, { min: 1, max: 6 }), { message: `--depth takes a whole number from 1 to 6, not "${value}"` }, value);
  }
  assert.throws(() => numberFlag('--depth', '0', { min: 1 }), UsageError);
  assert.throws(() => numberFlag('--limit', '9'.repeat(20), { min: 1 }), { message: `--limit takes a whole number from 1, not "${'9'.repeat(20)}"` });
  assert.throws(() => numberFlag('--timeout', '.5', { min: 0.1, max: 600, whole: false }), { message: '--timeout takes a number from 0.1 to 600, not ".5"' });
  assert.equal(rangeWords({ min: 20, max: 1000 }), 'a whole number from 20 to 1000');
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
