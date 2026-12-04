// SPDX-License-Identifier: Apache-2.0
// diff --outline: two docs compared by their sections only, and the MCP diff tool's outline view giving the same rows.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc diff-outline-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const write = (rel, value) => {
  const file = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
  return file;
};
async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const h = (id, level, text) => ({ id, type: 'heading', level, text });
const p = (text) => ({ type: 'paragraph', text });
// Usage moves up, Old notes goes, FAQ is retitled Questions (same id), Licence is new.
const before = { blocks: [h('guide', 1, 'Guide'), p('Read this first.'), h('install', 2, 'Install'), p('Run the installer now.'), h('notes', 2, 'Old notes'), p('Gone soon.'), h('faq', 2, 'FAQ'), p('Ask us.'), h('usage', 2, 'Usage'), p('Call it.')] };
const reorganised = { blocks: [h('guide', 1, 'Guide'), p('Read this first.'), h('usage', 2, 'Usage'), p('Call it with care.'), h('install', 2, 'Install'), p('Run the installer now.'), h('faq', 2, 'Questions'), p('Ask us.'), h('licence', 2, 'Licence'), p('Apache two.')] };
const [a, b] = [write('a.json', before), write('b.json', reorganised)];

const ROWS = [
  { path: '/blocks/0', status: 'same', heading: 'Guide', was: null, rank: 1, from: 0, to: 0, words: { before: 19, after: 20 } },
  { path: '/blocks/2', status: 'moved', heading: 'Usage', was: null, rank: 2, from: 8, to: 2, words: { before: 3, after: 5 } },
  { path: '/blocks/4', status: 'same', heading: 'Install', was: null, rank: 2, from: 2, to: 4, words: { before: 5, after: 5 } },
  { path: '/blocks/4', status: 'removed', heading: 'Old notes', was: null, rank: 2, from: 4, to: null, words: { before: 4, after: null } },
  { path: '/blocks/6', status: 'retitled', heading: 'Questions', was: 'FAQ', rank: 2, from: 6, to: 6, words: { before: 3, after: 3 } },
  { path: '/blocks/8', status: 'added', heading: 'Licence', was: null, rank: 2, from: null, to: 8, words: { before: null, after: 3 } },
];

test('diff --outline marks each section added, removed, moved or retitled, nested, with its words before and after', async () => {
  const r = await call(['diff', a, b, '--outline']);
  assert.deepEqual([r.status, r.stderr], [1, '']);
  assert.deepEqual(r.stdout.split('\n').slice(1), [
    '= Guide  19 → 20 words',
    '  > Usage: moved [8] → [2]  3 → 5 words',
    '  = Install  5 words',
    '  - Old notes: was at [4]  4 words',
    '  ~ Questions: was "FAQ"  3 words',
    '  + Licence  3 words',
    '',
  ]);
  assert.match(r.stdout, /: 1 added, 1 removed, 1 moved, 1 retitled\n/);
});

test('diff --outline colors a changed section and dims an unchanged one on a terminal', async () => {
  const r = await call(['diff', a, b, '--outline', '--color', 'always']);
  assert.ok(r.stdout.includes('\u001b[2m= Guide  19 → 20 words\u001b[0m'));
  assert.ok(r.stdout.includes('\u001b[32m  + Licence  3 words\u001b[0m'));
});

test('diff --outline pairs headings by id before text: swapped titles are two retitles, not a move', async () => {
  const x = write('x.json', [h('a', 2, 'Alpha'), h('b', 2, 'Beta')]);
  const y = write('y.json', [h('a', 2, 'Beta'), h('b', 2, 'Alpha')]);
  const r = await call(['diff', x, y, '--outline', '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((row) => [row.status, row.heading, row.was]), [['retitled', 'Beta', 'Alpha'], ['retitled', 'Alpha', 'Beta']]);
  // Without ids, a heading pairs with its equal text, so the same swap is a move.
  const r2 = await call(['diff', x, y, '--outline', '--json', '--ignore-ids']);
  assert.deepEqual(JSON.parse(r2.stdout).map((row) => row.status), ['moved', 'same']);
});

test('diff --outline pairs a renamed heading without an id by its closest text', async () => {
  const x = write('t1.json', [p('Intro.'), { type: 'heading', level: 2, text: 'Installing' }, p('Run it.')]);
  const y = write('t2.json', [p('Intro.'), { type: 'heading', level: 2, text: 'Install' }, p('Run it.')]);
  const r = await call(['diff', x, y, '--outline', '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((row) => [row.status, row.heading, row.was]), [['retitled', 'Install', 'Installing']]);
});

test('diff --outline --json gives one row per section', async () => {
  const r = await call(['diff', a, b, '--outline', '--json']);
  assert.deepEqual([r.status, JSON.parse(r.stdout)], [1, ROWS]);
  const same = await call(['diff', a, a, '--outline', '--json']);
  assert.equal(same.status, 0);
  assert.ok(JSON.parse(same.stdout).every((row) => row.status === 'same'));
});

test('diff --outline --markdown writes a nested list for a pull request', async () => {
  const r = await call(['diff', a, b, '--outline', '--markdown']);
  assert.equal(r.status, 1);
  assert.deepEqual(r.stdout.split('\n').slice(1), [
    '',
    '- Guide (19 → 20 words)',
    '  - **moved** Usage: moved \\[8\\] → \\[2\\] (3 → 5 words)',
    '  - Install (5 words)',
    '  - **removed** Old notes: was at \\[4\\] (4 words)',
    '  - **retitled** Questions: was “FAQ” (3 words)',
    '  - **added** Licence (3 words)',
    '',
  ]);
});

test('diff --outline on two folders outlines each paired doc whose sections differ', async () => {
  write('old/guide.json', before);
  write('new/guide.json', reorganised);
  write('old/same.json', before);
  write('new/same.json', { ...before, title: 'Same sections' });
  const r = await call(['diff', path.join(tmp, 'old'), path.join(tmp, 'new'), '--outline', '--json']);
  assert.deepEqual([r.status, JSON.parse(r.stdout)], [1, [{ from: 'guide.json', to: 'guide.json', sections: ROWS }]]);
  const text = await call(['diff', path.join(tmp, 'old'), path.join(tmp, 'new'), '--outline']);
  assert.match(text.stdout, /^guide\.json: 1 added, 1 removed, 1 moved, 1 retitled\n= Guide/);
});

test('diff --outline cannot go with --stat, --text, --html or --git', async () => {
  for (const flag of ['--stat', '--text', '--html', '--git']) {
    const r = await call(['diff', a, b, '--outline', flag]);
    assert.deepEqual([r.status, r.stderr.split('\n')[0]], [2, `portable-doc diff: --outline cannot go with ${flag}`]);
  }
});

test('MCP diff view outline gives the rows diff --outline --json gives', async () => {
  const reply = (await callTool({}, 'diff', { a: before, b: reorganised, view: 'outline' })).structuredContent;
  assert.deepEqual(reply, { same: false, outline: ROWS });
  const same = (await callTool({}, 'diff', { a: before, b: before, view: 'outline' })).structuredContent;
  assert.equal(same.same, true);
  await assert.rejects(callTool({}, 'diff', { a: [{ name: 'x.json', doc: before }], b: [{ name: 'x.json', doc: reorganised }], view: 'outline' }), /view outline compares two docs/);
});
