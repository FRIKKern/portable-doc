// SPDX-License-Identifier: Apache-2.0
// Every number flag goes through numberFlag (shared.js), its range stated once. Each one gets 0, -1,
// 1.5, 1e9 written out and as digits, NaN, Infinity, a word and an empty value: a value in range is
// run and must finish within a second of CPU on a small doc; any other is exit 2 naming the flag and range.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { loadCommands } from './registry.js';
import { numberFlag } from './shared.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'number-flags-'));
const DOC = { blocks: [{ type: 'heading', level: 1, text: 'Boats' }, { type: 'paragraph', text: 'A boat floats. Boats float well.' }, { type: 'heading', level: 2, text: 'Sails' }, { type: 'paragraph', text: 'A sail pulls.' }] };
const doc = path.join(dir, 'boats.json');
const other = path.join(dir, 'sails.json');
fs.writeFileSync(doc, JSON.stringify(DOC));
fs.writeFileSync(other, JSON.stringify(DOC));

// One row per number flag: the command's arguments around it, its range, and whether a value in
// range is run (false where the run needs git, a server, a watch loop or a budget, or no tried value is in range).
const ROWS = [
  { flag: '--width', args: ['render', doc, '--format', 'text'], min: 20, max: 1000 },
  { flag: '--heading-level', args: ['render', doc, '--format', 'slides'], min: 1, max: 6 },
  { flag: '--max-words', args: ['render', doc, '--format', 'chunks'], min: 1, max: 100000 },
  { flag: '--min-level', args: ['anchors', doc, '--unused'], min: 1, max: 6 },
  { flag: '--level', args: ['merge', doc, other, '--headings'], min: 1, max: 6 },
  { flag: '--depth', args: ['merge', doc, other, '--toc'], min: 1, max: 6 },
  { flag: '--level', args: ['split', doc, '-o', path.join(dir, 'parts')], min: 1, max: 6 },
  { flag: '--max-words', args: ['split', doc, '-o', path.join(dir, 'parts')], min: 1, max: 999999999 },
  { flag: '--max-minutes', args: ['split', doc, '-o', path.join(dir, 'parts')], min: 1, max: 999999999 },
  { flag: '--depth', args: ['toc', doc], min: 1, max: 6 },
  { flag: '--depth', args: ['outline', doc], min: 1, max: 6 },
  { flag: '--depth', args: ['tree', doc], min: 1, run: true },
  { flag: '--top', args: ['stats', doc], min: 1, run: true },
  { flag: '--near', args: ['stats', '--no-config', doc], min: 1 },
  { flag: '--limit', args: ['search', 'boat', doc], min: 1, run: true },
  { flag: '--limit', args: ['history', doc], min: 1 },
  { flag: '--limit', args: ['feed', dir, '--base-url', 'https://example.org/'], min: 1, run: true },
  { flag: '--min', args: ['words', doc], min: 1, run: true },
  { flag: '--words', args: ['excerpt', doc], min: 1, max: 500 },
  { flag: '--chars', args: ['excerpt', doc], min: 20, max: 1000 },
  { flag: '--max-words', args: ['lint', '--no-config', doc], min: 20, run: true },
  { flag: '--max-sentence-words', args: ['lint', '--no-config', doc], min: 10, run: true },
  { flag: '--max-words', args: ['check', '--no-config', doc], min: 20 },
  { flag: '--max-words', args: ['watch', '--no-config', dir], min: 20 },
  { flag: '--max-errors', args: ['validate', doc], min: 1, max: 1000 },
  { flag: '--max-errors', args: ['explain', doc], min: 1, max: 1000 },
  { flag: '--timeout', args: ['links', doc, '--check', '--external'], min: 0.1, max: 600, integer: false, run: true },
  { flag: '--port', args: ['preview', doc], min: 0, max: 65535 },
];

// Value flags whose value is a choice or a name, not a number in a range.
const NOT_RANGES = { 'format --indent': '2, 4 or tab', 'render --man-section': 'a manual section such as 1 or 3p' };

const VALUES = ['0', '-1', '1.5', '1e9', '1000000000', 'NaN', 'Infinity', 'ten', ''];
const NUMBER_SLOT = /(--[a-z][a-z-]*)[ =](?:N\b|n\b|<n>|<s>|percent\b)/g;

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true, fetch: async () => { throw new Error('no network in this test'); } };
  const started = process.cpuUsage();
  r.status = await main(args, io);
  const { user, system } = process.cpuUsage(started);
  r.cpu = user + system;
  return r;
}

test('every number flag a usage names has a row here, so a new one cannot skip its range', async () => {
  const named = new Set();
  for (const c of (await loadCommands()).values()) for (const [, flag] of c.usage.matchAll(NUMBER_SLOT)) if (Object.hasOwn(c.flags, flag)) named.add(`${c.name} ${flag}`);
  const rows = new Set([...ROWS.map((r) => `${r.args[0]} ${r.flag}`), ...Object.keys(NOT_RANGES)]);
  assert.ok(named.size >= 20, `only ${named.size} number flags found in the usages`);
  assert.deepEqual([...named].filter((f) => !rows.has(f)).sort(), [], 'number flags with no row');
  assert.deepEqual([...rows].filter((f) => !named.has(f)).sort(), [], 'rows whose usage names no such number flag');
});

test('each number flag runs a value in its range within a second and refuses any other with exit 2 naming its range', async () => {
  let ran = 0;
  for (const row of ROWS) {
    const { flag, args, min, max, integer = true } = row;
    for (const value of VALUES) {
      const name = `${args[0]} ${flag}=${value}`;
      let accepted;
      try {
        accepted = value !== '' && numberFlag(flag, value, { min, max, integer }) !== undefined;
      } catch {
        accepted = false;
      }
      // An accepted value is not run where the run would wait (watch, preview) or needs what is not here.
      if (accepted && !row.run) continue;
      const r = await call([...args, `${flag}=${value}`]);
      if (accepted) {
        ran++;
        assert.ok(r.status === 0 || r.status === 1, `${name}: exit ${r.status}, ${r.stderr}`);
        withinBudget(1000, r.cpu, name);
        continue;
      }
      assert.equal(r.status, 2, `${name}: exit ${r.status}`);
      assert.equal(r.stdout, '', name);
      const range = `from ${min}${max === undefined ? '' : ` to ${max}`}`;
      const words = value === '' ? `${flag} needs a value` : `${flag} takes ${integer ? 'a whole number' : 'a number'} ${range}, not "${value}"`;
      assert.ok(r.stderr.includes(words), `${name}: ${JSON.stringify(r.stderr)} does not say ${JSON.stringify(words)}`);
    }
  }
  assert.ok(ran >= 6, `only ${ran} in-range values were run`);
});

test('numberFlag takes plain digits in range, a point only when not integer, and names the range otherwise', () => {
  assert.equal(numberFlag('--x', undefined, { min: 1 }), undefined);
  assert.equal(numberFlag('--x', '007', { min: 1, max: 9 }), 7);
  assert.equal(numberFlag('--x', '0.5', { min: 0.1, max: 1, integer: false }), 0.5);
  for (const bad of ['1.5', '+3', '3e2', ' 3', '0x10', '10'.repeat(20)]) assert.throws(() => numberFlag('--x', bad, { min: 1, max: 1000 }), { message: `--x takes a whole number from 1 to 1000, not "${bad}"` }, bad);
  assert.throws(() => numberFlag('--x', '99999999999999999999', { min: 1 }), { message: '--x takes a whole number from 1, not "99999999999999999999"' });
  assert.throws(() => numberFlag('--x', '.5', { min: 0.1, max: 1, integer: false }), { message: '--x takes a number from 0.1 to 1, not ".5"' });
});

test('render --width 1e9 is refused before any text is laid out', async () => {
  const r = await call(['render', doc, '--format', 'text', '--width', '1000000000']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--width takes a whole number from 20 to 1000, not "1000000000"/);
});
