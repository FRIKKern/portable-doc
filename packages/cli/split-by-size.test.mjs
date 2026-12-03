import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'split-size-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const words = (n) => ({ type: 'paragraph', text: Array.from({ length: n }, () => 'word').join(' ') });
const heading = (level, text) => ({ type: 'heading', level, text });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
/** A section of `total` words: a one-word heading and a paragraph making up the rest. */
const section = (name, total, level = 2) => [heading(level, name), words(total - 1)];
const NAMES = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'];

/** Writes `blocks` as guide.json in `dir` and runs split on it with `more` args into dir/parts. */
async function split(dir, blocks, more) {
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify({ title: 'Guide', blocks }));
  const out = path.join(dir, 'parts');
  return { out, r: await call(['split', file, '-o', out, ...more]) };
}

const rows = (r, out) => JSON.parse(r.stdout).map((row) => [path.relative(out, row.file), row.words]);

test('six sections of 300 words under --max-words 700 make three parts of two sections', () =>
  inTmp(async (dir) => {
    const { out, r } = await split(dir, NAMES.flatMap((n) => section(n, 300)), ['--max-words', '700', '--dry-run', '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    assert.deepEqual(rows(r, out), [['01-alpha.json', 600], ['02-gamma.json', 600], ['03-epsilon.json', 600]]);
    assert.equal(fs.existsSync(out), false);
  }));

test('--max-minutes 2 is a budget of 460 words, so each 300-word section is its own part', () =>
  inTmp(async (dir) => {
    const { out, r } = await split(dir, NAMES.flatMap((n) => section(n, 300)), ['--max-minutes', '2', '--dry-run', '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(rows(r, out).map((row) => row[1]), [300, 300, 300, 300, 300, 300]);
  }));

test('a 2,000-word section with three subsections is cut at its subheadings', () =>
  inTmp(async (dir) => {
    const blocks = [...section('Guide', 50), ...section('First', 650, 3), ...section('Second', 650, 3), ...section('Third', 650, 3)];
    const { out, r } = await split(dir, blocks, ['--max-words', '700', '--dry-run', '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    assert.deepEqual(rows(r, out), [['01-guide.json', 700], ['02-second.json', 650], ['03-third.json', 650]]);
  }));

test('a 1,500-word section with no subheading is kept whole, with a warning naming it and its size', () =>
  inTmp(async (dir) => {
    const { out, r } = await split(dir, [...section('Reference', 1500), ...section('Notes', 100)], ['--max-words', '700', '--dry-run', '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /warning: Reference: 1500 words \(7 min\), over the budget and kept whole/);
    assert.deepEqual(rows(r, out), [['01-reference.json', 1500], ['02-notes.json', 100]]);
  }));

test('a link to a section in another part is rewritten to that part', () =>
  inTmp(async (dir) => {
    const blocks = [heading(2, 'Alpha'), words(298), linked('#epsilon'), ...NAMES.slice(1).flatMap((n) => section(n, 300))];
    const { out, r } = await split(dir, blocks, ['--max-words', '700', '--index']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(fs.readdirSync(out).sort(), ['01-alpha.json', '02-gamma.json', '03-epsilon.json', 'index.json']);
    const first = JSON.parse(fs.readFileSync(path.join(out, '01-alpha.json'), 'utf8'));
    assert.equal(first.blocks.at(-3).content[0].marks[0].href, './03-epsilon.json#epsilon');
    assert.match(r.stderr, /link #epsilon -> \.\/03-epsilon\.json#epsilon/);
  }));

test('--max-words takes a whole number above 0', () =>
  inTmp(async (dir) => {
    const { r } = await split(dir, section('Alpha', 10), ['--max-words', '0']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--max-words takes a whole number above 0/);
  }));
