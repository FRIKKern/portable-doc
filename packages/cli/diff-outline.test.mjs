// SPDX-License-Identifier: Apache-2.0
// diff --outline: two docs' sections marked added, removed, moved and retitled with their words,
// as terminal lines, --json rows and a --markdown list, for two docs and two folders; MCP diff view outline.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc diff-outline-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const write = (value, name = `doc-${n++}.json`) => {
  const file = path.join(tmp, name);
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

const h = (id, text, level = 2) => ({ id, type: 'heading', level, text });
const p = (id, text) => ({ id, type: 'paragraph', text });
// Before: Intro, Setup (with Legacy under it), Usage, FAQ. After: FAQ moved up, Setup retitled, Legacy removed, API added.
const before = { blocks: [h('h-intro', 'Intro'), p('p1', 'One two three.'), h('h-setup', 'Setup'), p('p2', 'Install it first.'), h('h-legacy', 'Legacy', 3), p('p3', 'Old versions.'), h('h-usage', 'Usage'), p('p4', 'Run it.'), h('h-faq', 'FAQ'), p('p5', 'Ask us.')] };
const after2 = { blocks: [h('h-intro', 'Intro'), p('p1', 'One two three.'), h('h-faq', 'FAQ'), p('p5', 'Ask us.'), h('h-setup', 'Getting started'), p('p2', 'Install it first, now.'), h('h-usage', 'Usage'), p('p4', 'Run it.'), h('h-api', 'API'), p('p6', 'Call it from code.')] };

test('diff --outline marks each section added, removed, moved and retitled with its words', async () => {
  const r = await call(['diff', write(before, 'old.json'), write(after2, 'new.json'), '--outline']);
  assert.equal(r.stderr, '');
  assert.equal(r.status, 1);
  const lines = r.stdout.split('\n');
  assert.match(lines[0], /old\.json → .*new\.json: 1 added, 1 removed, 1 moved, 1 retitled, 2 unchanged$/);
  assert.deepEqual(lines.slice(1), [
    '  Intro  (4 → 4 words)',
    '> FAQ  (moved from [8]; 3 → 3 words)',
    '~ Getting started  (was "Setup"; 7 → 6 words)',
    '-   Legacy  (3 words)',
    '  Usage  (3 → 3 words)',
    '+ API  (5 words)',
    '',
  ]);
});

test('diff --outline exits 0 when only the words changed, not the sections', async () => {
  const edited = { blocks: before.blocks.map((b) => (b.id === 'p4' ? p('p4', 'Run it with a file.') : b)) };
  const r = await call(['diff', write(before), write(edited), '--outline']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^ {2}Usage {2}\(3 → 6 words\)$/m);
  assert.doesNotMatch(r.stdout, /\u001b/);
});

test('matching by id beats matching by text', async () => {
  const a = { blocks: [h('x', 'Alpha'), h('y', 'Beta')] };
  const b = { blocks: [h('x', 'Beta'), h('y', 'Alpha')] };
  const r = await call(['diff', write(a), write(b), '--outline', '--json']);
  assert.deepEqual(JSON.parse(r.stdout).map((row) => [row.status, row.title.before, row.title.after]), [['retitled', 'Alpha', 'Beta'], ['retitled', 'Beta', 'Alpha']]);
  // Without ids, a heading near in text is the same section retitled; one far from it is removed and added.
  const c = { blocks: [h(undefined, 'Set up'), h(undefined, 'FAQ')] };
  const d = { blocks: [h(undefined, 'Setup'), h(undefined, 'API')] };
  const s = await call(['diff', write(c), write(d), '--outline', '--json']);
  assert.deepEqual(JSON.parse(s.stdout).map((row) => row.status), ['retitled', 'removed', 'added']);
});

test('diff --outline --json gives one row per section', async () => {
  const r = await call(['diff', write(before), write(after2), '--outline', '--json']);
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(rows[1], { path: '/blocks/2', status: 'moved', title: { before: 'FAQ', after: 'FAQ' }, from: 8, to: 2, depth: 0, words: { before: 3, after: 3 } });
  assert.deepEqual(rows[3], { path: '/blocks/4', status: 'removed', title: { before: 'Legacy', after: null }, from: 4, to: null, depth: 1, words: { before: 3, after: null } });
  assert.deepEqual(rows.at(-1).words, { before: null, after: 5 });
  assert.equal(r.status, 1);
});

test('diff --outline --markdown gives a nested list', async () => {
  const r = await call(['diff', write(before), write(after2), '--outline', '--markdown']);
  const lines = r.stdout.split('\n');
  assert.equal(lines[1], '');
  assert.deepEqual(lines.slice(2, 7), [
    '- Intro (4 → 4 words)',
    '- **moved** FAQ (moved from [8]; 3 → 3 words)',
    '- **retitled** Getting started (was "Setup"; 7 → 6 words)',
    '  - **removed** Legacy (3 words)',
    '- Usage (3 → 3 words)',
  ]);
});

test('diff --outline on two folders outlines each doc whose sections changed', async () => {
  const [x, y] = [path.join(tmp, 'f1'), path.join(tmp, 'f2')];
  write(before, 'f1/guide.json');
  write(after2, 'f2/guide.json');
  write(before, 'f1/same.json');
  write({ blocks: before.blocks.map((b) => (b.id === 'p1' ? p('p1', 'Other words.') : b)) }, 'f2/same.json');
  const r = await call(['diff', x, y, '--outline']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /: 1 doc with section changes\n~ guide\.json: 1 added, 1 removed, 1 moved, 1 retitled, 2 unchanged\n {4}Intro {2}\(4 → 4 words\)\n {2}> FAQ/);
  assert.doesNotMatch(r.stdout, /same\.json/);
  const rows = JSON.parse((await call(['diff', x, y, '--outline', '--json'])).stdout);
  assert.deepEqual(rows.map((d) => [d.path, d.kind, d.sections.length]), [['guide.json', 'changed', 6]]);
});

test('--outline cannot go with --text, --stat or --html', async () => {
  for (const flag of ['--text', '--stat', '--html']) {
    const r = await call(['diff', write(before), write(after2), '--outline', flag]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, new RegExp(`--outline cannot go with ${flag}`));
  }
});

test('MCP diff view outline gives the rows diff --outline --json gives', async () => {
  const cli = JSON.parse((await call(['diff', write(before), write(after2), '--outline', '--json'])).stdout);
  const out = (await callTool({}, 'diff', { a: before, b: after2, view: 'outline' })).structuredContent;
  assert.deepEqual(out, { same: false, outline: cli });
  assert.equal((await callTool({}, 'diff', { a: before, b: before, view: 'outline' })).structuredContent.same, true);
});
