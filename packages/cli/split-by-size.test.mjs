// split --max-words groups sections into parts under a word budget, cutting an oversized section
// at its subheadings, keeping one with none whole with a warning, and moving links between parts.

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

const filler = (n) => ({ type: 'paragraph', text: Array(n).fill('word').join(' ') });
const heading = (level, text) => ({ type: 'heading', level, text });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
// Six sections of 300 words each: a two-word heading and 298 words.
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const six = (first = [filler(298)]) => ({ title: 'Guide', blocks: LETTERS.flatMap((l, i) => [heading(2, `Part ${l}`), ...(i === 0 ? first : [filler(298)])]) });

async function split(dir, doc, extra) {
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const out = path.join(dir, 'parts');
  return { out, r: await call(['split', file, '-o', out, ...extra]) };
}
const listed = (out) => fs.readdirSync(out).sort();
const read = (out, name) => JSON.parse(fs.readFileSync(path.join(out, name), 'utf8'));

test('six sections of 300 words with --max-words 700 make three parts of two sections', () =>
  inTmp(async (dir) => {
    const { out, r } = await split(dir, six(), ['--max-words', '700']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    assert.deepEqual(listed(out), ['01-part-a.json', '02-part-c.json', '03-part-e.json']);
    const headings = (name) => read(out, name).blocks.filter((b) => b.type === 'heading').map((b) => b.text);
    assert.deepEqual(headings('02-part-c.json'), ['Part C', 'Part D']);
    assert.equal(read(out, '01-part-a.json').title, 'Guide — Part A');
  }));

test('a 2,000-word section with three subsections is cut at its subheadings', () =>
  inTmp(async (dir) => {
    // Big: 1 + 199 words of lead; each subsection 2 + 598 words.
    const doc = { blocks: [heading(2, 'Big'), filler(199), ...['One', 'Two', 'Three'].flatMap((t) => [heading(3, `Sub ${t}`), filler(598)])] };
    const { out, r } = await split(dir, doc, ['--max-words', '700']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    assert.deepEqual(listed(out), ['01-big.json', '02-sub-one.json', '03-sub-two.json', '04-sub-three.json']);
    assert.deepEqual(read(out, '01-big.json').blocks, [heading(2, 'Big'), filler(199)]);
  }));

test('a 1,500-word section with no subheadings is kept whole with a warning naming it and its words', () =>
  inTmp(async (dir) => {
    const doc = { blocks: [heading(2, 'Long'), filler(1499), heading(2, 'Short'), filler(99)] };
    const { out, r } = await split(dir, doc, ['--max-words', '700']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /: Long: 1500 words, over the budget of 700, and no subheading to cut at; kept whole\n$/);
    assert.deepEqual(listed(out), ['01-long.json', '02-short.json']);
    assert.equal(read(out, '01-long.json').blocks.length, 2);
  }));

test('links to a section in another part are rewritten, links within a part are left', () =>
  inTmp(async (dir) => {
    const { out, r } = await split(dir, six([filler(296), linked('#part-f'), linked('#part-b')]), ['--max-words', '700']);
    assert.equal(r.status, 0, r.stderr);
    const hrefs = read(out, '01-part-a.json').blocks.filter((b) => b.content).map((b) => b.content[0].marks[0].href);
    assert.deepEqual(hrefs, ['./03-part-e.json#part-f', '#part-b']);
    assert.match(r.stderr, /01-part-a\.json: \/blocks\/2: link #part-f -> \.\/03-part-e\.json#part-f\n/);
  }));

test('--dry-run --json lists the parts with their words and writes nothing; --max-minutes gives the budget in minutes', () =>
  inTmp(async (dir) => {
    for (const budget of [['--max-words', '700'], ['--max-minutes', '3']]) {
      const { out, r } = await split(dir, six(), [...budget, '--dry-run', '--json']);
      assert.equal(r.status, 0, r.stderr);
      const rows = JSON.parse(r.stdout);
      // 3 minutes is 690 words: two sections of 300 fit, three do not.
      assert.deepEqual(rows.map((x) => [path.basename(x.file), x.words]), [['01-part-a.json', 600], ['02-part-c.json', 600], ['03-part-e.json', 600]]);
      assert.equal(fs.existsSync(out), false);
    }
  }));

test('--max-words takes a whole number above 0', () =>
  inTmp(async (dir) => {
    for (const bad of ['0', '1.5', 'ten']) {
      const { r } = await split(dir, six(), ['--max-words', bad]);
      assert.equal(r.status, 2, bad);
      assert.match(r.stderr, /--max-words takes a whole number above 0/);
    }
  }));
