// SPDX-License-Identifier: Apache-2.0
// format --headings <n>: each doc's highest heading moves to level n, the rest with it, and jumps
// close as lint --fix closes heading-jump; ids and order kept; --check exits 1 on a doc it would change.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { shiftHeadings } from './format-headings.js';
import { main } from './index.js';
import { fixDoc } from './lint-fix-core.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const laid = (doc) => `${JSON.stringify(doc, null, 2)}\n`;
const heading = (id, level) => ({ type: 'heading', id, level, text: `Part ${id}` });
const para = (id) => ({ type: 'paragraph', id, text: 'Tide tables for the harbour.' });

// From h1 with an h3 under it; from h3; already at h2.
const fromOne = { title: 'One', blocks: [heading('a1', 1), para('p1'), heading('a2', 3), heading('a3', 1)] };
const fromThree = { title: 'Three', blocks: [{ type: 'h3', id: 'b1', text: 'Start' }, para('p2'), { type: 'h4', id: 'b2', text: 'Under' }] };
const atTwo = { title: 'Two', blocks: [heading('c1', 2), heading('c2', 3), heading('c3', 2)] };

const levels = (doc) => doc.blocks.filter((b) => b.type !== 'paragraph').map((b) => [b.id, b.level ?? Number(b.type.slice(1))]);
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-format-headings-'));
  const files = { one: path.join(dir, 'one.json'), three: path.join(dir, 'three.json'), two: path.join(dir, 'two.json') };
  fs.writeFileSync(files.one, laid(fromOne));
  fs.writeFileSync(files.three, laid(fromThree));
  fs.writeFileSync(files.two, laid(atTwo));
  return { dir, files };
}

test('--check --headings 2 names the docs at h1 and h3 with each move and exits 1; the doc at h2 is not named', async () => {
  const { dir, files } = folder();
  try {
    const r = await call(['format', dir, '--check', '--headings', '2']);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(
      r.stdout,
      `${files.one}: headings would change\n  /blocks/0: h1 -> h2\n  /blocks/3: h1 -> h2\n` +
        `${files.three}: headings would change\n  /blocks/0: h3 -> h2\n  /blocks/2: h4 -> h3\n`,
    );
    assert.deepEqual(read(files.one), fromOne, '--check changes nothing');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('--write --headings 2 puts each top at h2 with no jumps, ids and order kept; --check then exits 0', async () => {
  const { dir, files } = folder();
  try {
    const w = await call(['format', dir, '--write', '--headings', '2']);
    assert.equal(w.status, 0, w.stderr);
    assert.match(w.stdout, /one\.json: formatted\n {2}\/blocks\/0: h1 -> h2\n {2}\/blocks\/3: h1 -> h2\n/);
    assert.doesNotMatch(w.stdout, /two\.json/);
    // h1 p h3 h1 -> h2 p h3 h2: shifted by one, then the h4 jump closed to h3.
    assert.deepEqual(levels(read(files.one)), [['a1', 2], ['a2', 3], ['a3', 2]]);
    assert.deepEqual(levels(read(files.three)), [['b1', 2], ['b2', 3]]);
    assert.deepEqual(read(files.one).blocks.map((b) => b.id), ['a1', 'p1', 'a2', 'a3']);
    assert.equal(read(files.three).blocks[0].type, 'h2', 'an hN heading keeps its hN form');
    assert.equal(fs.readFileSync(files.two, 'utf8'), laid(atTwo), 'the doc already at h2 is unchanged');
    const again = await call(['format', dir, '--check', '--headings', '2']);
    assert.equal(again.status, 0, again.stdout);
    assert.equal(again.stdout, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the jump fix is lint --fix heading-jump: at the same top, both give the same levels', () => {
  const jumpy = () => ({ blocks: [heading('x1', 1), heading('x2', 4), heading('x3', 5), heading('x4', 2), heading('x5', 6)] });
  const formatted = jumpy();
  shiftHeadings(formatted, 1);
  const fixed = jumpy();
  fixDoc(fixed.blocks, new Set(['empty-paragraph', 'terms', 'repeated-word', 'heading-case', 'linked-heading-id']));
  assert.deepEqual(levels(formatted), levels(fixed));
  assert.deepEqual(levels(formatted), [['x1', 1], ['x2', 2], ['x3', 3], ['x4', 2], ['x5', 3]]);
});

test('a string level stays a string, a level past 6 stays 6, and a doc with no heading has no change', () => {
  const doc = { blocks: [heading('s1', '1'), heading('s2', '6')] };
  assert.deepEqual(shiftHeadings(doc, 3), [
    { path: '/blocks/0', from: 1, to: 3 },
    { path: '/blocks/1', from: 6, to: 4 },
  ]);
  assert.deepEqual(levels(doc), [['s1', '3'], ['s2', '4']]);
  const deep = { blocks: [heading('d1', 2), heading('d2', 3)] };
  shiftHeadings(deep, 6);
  assert.deepEqual(levels(deep), [['d1', 6], ['d2', 6]]);
  assert.deepEqual(shiftHeadings({ blocks: [para('p')] }, 2), []);
});
