// split --max-words groups sections into parts under a word budget, cutting an oversized one at its subheadings.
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

const heading = (value, level = 2) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const words = (n) => ({ type: 'paragraph', content: [{ type: 'text', value: Array(n).fill('word').join(' ') }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
// A section of `n` words: its one-word heading and n - 1 words under it.
const section = (name, n, level = 2) => [heading(name, level), words(n - 1)];
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

// Six sections of 300 words; the first holds a link to the fifth (298 words and "see").
const six = {
  title: 'Guide',
  blocks: [heading('One'), words(298), linked('#five'), ...['Two', 'Three', 'Four', 'Five', 'Six'].flatMap((name) => section(name, 300))],
};

test('six sections of 300 words with --max-words 700 give three parts of two sections, the link following its heading', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    const out = path.join(dir, 'parts');
    fs.writeFileSync(file, JSON.stringify(six));
    const r = await call(['split', file, '-o', out, '--max-words', '700']);
    assert.equal(r.status, 0, r.stderr);
    const names = ['01-one.json', '02-three.json', '03-five.json'];
    assert.deepEqual(fs.readdirSync(out).sort(), names);
    const parts = names.map((n) => read(path.join(out, n)));
    assert.deepEqual(parts.map((p) => p.title), ['Guide — One', 'Guide — Three', 'Guide — Five']);
    assert.deepEqual(parts.map((p) => p.blocks.filter((b) => b.type === 'heading').map((b) => b.content[0].value)), [['One', 'Two'], ['Three', 'Four'], ['Five', 'Six']]);
    assert.equal(parts[0].blocks[2].content[0].marks[0].href, './03-five.json#five');
    assert.equal(r.stderr, `${path.join(out, '01-one.json')}: /blocks/2: link #five -> ./03-five.json#five\n`);
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
  }));

test('--dry-run --json lists the three parts with their words (links kept, as a rewritten one prints its file); --max-minutes 3 (690 words) cuts the same', () =>
  inTmp(async (dir) => {
    const out = path.join(dir, 'parts');
    for (const budget of [['--max-words', '700'], ['--max-minutes', '3']]) {
      const r = await call(['split', '-o', out, ...budget, '--keep-links', '--dry-run', '--json'], JSON.stringify(six));
      assert.equal(r.status, 0, r.stderr);
      const rows = JSON.parse(r.stdout);
      assert.deepEqual(rows.map((row) => [path.basename(row.file), row.words]), [['01-one.json', 600], ['02-three.json', 600], ['03-five.json', 600]]);
    }
    assert.equal(fs.existsSync(out), false);
  }));

test('a 2,000-word section with three subsections is cut at its subheadings', () =>
  inTmp(async (dir) => {
    const out = path.join(dir, 'parts');
    const doc = { blocks: [heading('Big'), words(199), ...['Alpha', 'Beta', 'Gamma'].flatMap((name) => section(name, 600, 3))] };
    const r = await call(['split', '-o', out, '--max-words', '700', '--dry-run', '--json'], JSON.stringify(doc));
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    assert.deepEqual(JSON.parse(r.stdout).map((row) => [path.basename(row.file), row.words]), [['01-big.json', 200], ['02-alpha.json', 600], ['03-beta.json', 600], ['04-gamma.json', 600]]);
  }));

test('a 1,500-word section with no subheadings is kept whole, with a warning naming it and its words', () =>
  inTmp(async (dir) => {
    const out = path.join(dir, 'parts');
    const doc = { blocks: [...section('Small', 100), ...section('Huge', 1500), ...section('Tail', 100)] };
    const r = await call(['split', '-o', out, '--max-words', '700'], JSON.stringify(doc));
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /"Huge" has 1500 words, over the 700-word budget, and no subheading to cut at; kept whole as one part/);
    assert.deepEqual(fs.readdirSync(out).sort(), ['01-small.json', '02-huge.json', '03-tail.json']);
    assert.equal(read(path.join(out, '02-huge.json')).blocks.length, 2);
  }));

test('--max-words takes a whole number above 0', async () => {
  for (const bad of ['0', '-3', 'many', '1.5']) assert.equal((await call(['split', '-o', 'x', '--max-words', bad], JSON.stringify(six))).status, 2);
});
