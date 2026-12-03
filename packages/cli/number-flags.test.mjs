// SPDX-License-Identifier: Apache-2.0
// Every number flag takes digits within its stated range, or is a usage error (exit 2) naming the
// flag and the range: never NaN as "no limit", -1 as a huge loop, or 1e9 as a memory spike. The
// flags come from each command's usage (a value placeholder of N, n, <n>, <s> or percent), so a new
// number flag fails here until it has its row below; the ranges are numberFlag's in shared.js.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { loadCommands } from './registry.js';

const NUMBER = /(--[a-z][a-z-]*)[ =](?:(?:N|n|percent)\b|<n>|<s>)/g;
// A placeholder that reads as a number but is not one, each with why.
const NOT_NUMBERS = { render: { '--man-section': 'a man section name, as 1 or 3p' } };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'number-flags-'));
const doc = path.join(dir, 'doc.json');
fs.writeFileSync(doc, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'One' }, { type: 'toc' }, { type: 'paragraph', text: 'A few words here.' }] }));
const folder = path.join(dir, 'blog');
fs.mkdirSync(folder);
fs.copyFileSync(doc, path.join(folder, 'post.json'));
const parts = path.join(dir, 'parts');

// command -> flag -> its range, the arguments that go with it, and run: false where an accepted value
// would serve, watch, reach the network or read git history (those refuse a bad value before any of that).
const FLAGS = {
  anchors: { '--min-level': { min: 1, max: 6, with: ['--unused', doc] } },
  check: { '--max-words': { min: 20, max: 1000000, with: [doc] } },
  excerpt: { '--words': { min: 1, max: 500, with: [doc] }, '--chars': { min: 20, max: 1000, with: [doc] } },
  explain: { '--max-errors': { min: 1, max: 1000, with: [doc] } },
  feed: { '--limit': { min: 1, max: 1000000, with: [folder, '--base-url', 'https://example.org/', '-o', path.join(dir, 'feed.xml')] } },
  format: { '--indent': { choices: ['2', '4', 'tab'], with: [doc] } },
  history: { '--limit': { min: 1, max: 1000000, with: [doc], run: false } },
  links: { '--timeout': { min: 0.1, max: 600, integer: false, with: ['--check', '--external', doc], run: false } },
  lint: { '--max-words': { min: 20, max: 1000000, with: [doc] }, '--max-sentence-words': { min: 10, max: 1000000, with: [doc] } },
  merge: { '--level': { min: 1, max: 6, with: ['--headings', doc, doc] } },
  outline: { '--depth': { min: 1, max: 6, with: [doc] } },
  preview: { '--port': { min: 0, max: 65535, with: [doc], run: false } },
  render: {
    '--width': { min: 20, max: 1000, with: ['--format', 'text', doc] },
    '--heading-level': { min: 1, max: 6, with: ['--format', 'slides', doc] },
    '--max-words': { min: 1, max: 100000, with: ['--format', 'chunks', doc] },
  },
  search: { '--limit': { min: 1, max: 1000000, with: ['words', doc] } },
  split: { '--level': { min: 1, max: 6, with: [doc, '-o', parts, '--dry-run'] }, '--max-words': { min: 1, max: 999999999, with: [doc, '-o', parts, '--dry-run'] }, '--max-minutes': { min: 1, max: 999999999, with: [doc, '-o', parts, '--dry-run'] } },
  stats: { '--top': { min: 1, max: 1000000, with: [doc] }, '--near': { min: 1, max: 1000, with: [doc], run: false } },
  toc: { '--depth': { min: 1, max: 6, with: [doc] } },
  tree: { '--depth': { min: 1, max: 1000, with: [doc] } },
  validate: { '--max-errors': { min: 1, max: 1000, with: [doc] } },
  watch: { '--max-words': { min: 20, max: 1000000, with: [dir, '--no-config'], run: false } },
  words: { '--min': { min: 1, max: 1000000, with: [doc] } },
};

// 1e9 in digits too, as the value a whole-number check would let through.
const VALUES = ['0', '-1', '1.5', '1e9', '1000000000', 'NaN', 'Infinity', 'ten', ''];

/** Whether `value` is one the flag's row accepts. */
function accepts(row, value) {
  if (row.choices) return row.choices.includes(value);
  return (row.integer === false ? /^[0-9]+(?:\.[0-9]+)?$/ : /^[0-9]+$/).test(value) && Number(value) >= row.min && Number(value) <= row.max;
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const started = process.cpuUsage();
  r.status = await main(args, io);
  const { user, system } = process.cpuUsage(started);
  r.cpu = user + system;
  return r;
}

test('every number flag a usage names has its row here, and every row is a flag its parser takes', async () => {
  const commands = await loadCommands();
  const problems = [];
  for (const c of commands.values()) {
    const named = new Set([...c.usage.matchAll(NUMBER)].map((m) => m[1]).filter((f) => !Object.hasOwn(NOT_NUMBERS[c.name] ?? {}, f)));
    for (const flag of named) if (!Object.hasOwn(FLAGS[c.name] ?? {}, flag)) problems.push(`${c.name} ${flag}: a number flag with no row in FLAGS`);
  }
  for (const [name, rows] of Object.entries(FLAGS)) for (const flag of Object.keys(rows)) if (!Object.hasOwn(commands.get(name)?.flags ?? {}, flag)) problems.push(`${name} ${flag}: not a flag its parser takes`);
  assert.deepEqual(problems, []);
  assert.ok(Object.values(FLAGS).flatMap(Object.keys).length >= 25, 'too few number flags: is the usage read at all?');
});

for (const [name, rows] of Object.entries(FLAGS)) {
  test(`${name}: each number flag refuses what it cannot use with exit 2 naming the flag and its range`, async () => {
    for (const [flag, row] of Object.entries(rows)) {
      const range = row.choices ? `takes ${row.choices.slice(0, -1).join(', ')} or ${row.choices.at(-1)}` : `from ${row.min} to ${row.max}`;
      for (const value of VALUES.filter((v) => !accepts(row, v))) {
        const r = await call([name, `${flag}=${value}`, ...row.with]);
        const what = `${name} ${flag}=${value}`;
        assert.equal(r.status, 2, `${what}: exit ${r.status}, ${r.stderr}`);
        assert.ok(r.stderr.startsWith(`portable-doc ${name}: ${flag} `), `${what}: ${r.stderr.split('\n')[0]}`);
        assert.match(r.stderr.split('\n')[0], value === '' ? / needs a value$/ : new RegExp(range.replace(/\./g, '\\.')), what);
      }
    }
  });

  test(`${name}: a number flag's lowest and highest values are taken, and the run stays small`, async () => {
    for (const [flag, row] of Object.entries(rows)) {
      if (row.run === false) continue;
      for (const value of row.choices ?? [String(row.min), String(row.max)]) {
        assert.ok(accepts(row, value));
        const r = await call([name, `${flag}=${value}`, ...row.with]);
        assert.ok(!r.stderr.includes(`${name}: ${flag} `), `${name} ${flag}=${value} refused: ${r.stderr.split('\n')[0]}`);
        withinBudget(1000, r.cpu, `${name} ${flag}=${value}`);
      }
    }
  });
}

test('render --width 1e9, in digits or not, is refused rather than wrapping at a billion cells', async () => {
  for (const width of ['1e9', '1000000000']) {
    const r = await call(['render', '--format', 'text', `--width=${width}`, doc]);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, new RegExp(`^portable-doc render: --width takes a whole number from 20 to 1000, not ${width}\\n`));
  }
});
