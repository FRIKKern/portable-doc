// SPDX-License-Identifier: Apache-2.0
// format --headings <n>: each doc's highest heading moved to level n, the rest shifted with it and
// jumps closed by lint --fix's heading-jump fix; ids and order kept; --check names, --write rewrites.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { shiftHeadings } from './format-headings.js';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const head = (id, level, text) => ({ type: 'heading', id, level, text });
const para = (id, text) => ({ type: 'paragraph', id, text });
// Starts at h1 with an h3 under it; starts at h3; already at h2 with no jumps.
const DOCS = {
  'a.json': { title: 'Tides', blocks: [head('a1', 1, 'Tides'), para('a2', 'High water.'), head('a3', 3, 'Spring tides'), head('a4', 1, 'Neaps')] },
  'b.json': { title: 'Boats', blocks: [head('b1', 3, 'Boats'), head('b2', 4, 'Hulls'), para('b3', 'Wood.'), head('b4', 3, 'Sails')] },
  'c.json': { title: 'Ropes', blocks: [head('c1', 2, 'Ropes'), head('c2', 3, 'Knots')] },
};

const laid = (doc) => `${JSON.stringify(doc, null, 2)}\n`;
const levels = (doc) => doc.blocks.filter((b) => b.type === 'heading').map((b) => b.level);
const ids = (doc) => doc.blocks.map((b) => b.id);

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-format-headings-'));
  for (const [name, doc] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, name), laid(doc));
  return dir;
}
const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));

test('format --check --headings 2 names the docs at h1 and h3 with each move, exit 1, and leaves the files as they were', async () => {
  const dir = folder();
  try {
    const r = await call(['format', '--check', '--headings', '2', dir]);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /a\.json: headings would move\n {2}\/blocks\/0: h1 -> h2\n {2}\/blocks\/3: h1 -> h2\n/);
    assert.match(r.stdout, /b\.json: headings would move\n {2}\/blocks\/0: h3 -> h2\n {2}\/blocks\/1: h4 -> h3\n {2}\/blocks\/3: h3 -> h2\n/);
    // a.json's h3 shifts to h4, a jump under h2, and the jump fix brings it back to h3: no move to name.
    assert.doesNotMatch(r.stdout, /\/blocks\/2/);
    assert.doesNotMatch(r.stdout, /c\.json/);
    for (const name of Object.keys(DOCS)) assert.equal(fs.readFileSync(path.join(dir, name), 'utf8'), laid(DOCS[name]));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('format --write --headings 2 puts each top heading at h2 with no jumps, ids and order kept; --check then exits 0', async () => {
  const dir = folder();
  try {
    const r = await call(['format', '--write', '--headings', '2', dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /a\.json: headings moved\n/);
    assert.match(r.stdout, /b\.json: headings moved\n/);
    assert.doesNotMatch(r.stdout, /c\.json/);
    assert.deepEqual(levels(read(dir, 'a.json')), [2, 3, 2]);
    assert.deepEqual(levels(read(dir, 'b.json')), [2, 3, 2]);
    for (const name of ['a.json', 'b.json']) {
      assert.deepEqual(ids(read(dir, name)), ids(DOCS[name]));
      assert.deepEqual(read(dir, name).blocks.map((b) => b.text), DOCS[name].blocks.map((b) => b.text));
    }
    assert.equal(fs.readFileSync(path.join(dir, 'c.json'), 'utf8'), laid(DOCS['c.json']));
    const again = await call(['format', '--check', '--headings', '2', dir]);
    assert.equal(again.status, 0, again.stdout);
    assert.equal(again.stdout, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('format --headings prints the one doc with its headings moved; a level past 6 is a usage error', async () => {
  const r = await call(['format', '--headings', '1'], JSON.stringify(DOCS['b.json']));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(levels(JSON.parse(r.stdout)), [1, 2, 1]);
  const bad = await call(['format', '--headings', '7'], JSON.stringify(DOCS['b.json']));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--headings takes a whole number from 1 to 6, not "7"/);
});

test('shiftHeadings keeps h1 to h6 names as names, stops at h6 and closes the jump that leaves', () => {
  const doc = { blocks: [{ type: 'h1', id: 'x', text: 'Top' }, { type: 'callout', id: 'y', slots: { body: [{ type: 'h6', id: 'z', text: 'Low' }] } }] };
  const moved = shiftHeadings(doc, 3);
  assert.equal(doc.blocks[0].type, 'h3');
  // h6 would be h8: it stays h6, then the jump from h3 brings it to h4.
  assert.equal(doc.blocks[1].slots.body[0].type, 'h4');
  assert.deepEqual(moved, [{ path: '/blocks/0', from: 1, to: 3 }, { path: '/blocks/1/slots/body/0', from: 6, to: 4 }]);
  assert.deepEqual(shiftHeadings({ blocks: [para('p', 'No headings.')] }, 2), []);
  assert.deepEqual(shiftHeadings({ title: 'No blocks' }, 2), []);
});
