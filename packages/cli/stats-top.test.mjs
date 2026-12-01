import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const words = (n) => Array.from({ length: n }, () => 'boat').join(' ');
const doc = (n) => ({ blocks: [{ type: 'paragraph', text: words(n) }] });

test('stats --top N lists the N docs with the most words, most first, then the total of every doc', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-top-'));
  const file = (name) => path.join(dir, name);
  // Two docs of 300 words: the tie goes to the file name first in order, moorings before tides.
  fs.writeFileSync(file('short.json'), JSON.stringify(doc(10)));
  fs.writeFileSync(file('long.json'), JSON.stringify(doc(900)));
  fs.writeFileSync(file('tides.json'), JSON.stringify(doc(300)));
  fs.writeFileSync(file('moorings.json'), JSON.stringify(doc(300)));

  const text = await call(['stats', '--top', '2', dir]);
  assert.equal(text.status, 0, text.stderr);
  assert.equal(
    text.stdout,
    `${file('long.json')}: 900 words, 4 min read, 1 block\n` +
      `${file('moorings.json')}: 300 words, 2 min read, 1 block\n` +
      'total: 4 docs, 4 blocks (paragraph 4), 1510 words, 0 headings, 0 links, 0 images, 7 min read\n',
  );

  const json = await call(['stats', '--json', '--top=2', dir]);
  assert.equal(json.status, 0, json.stderr);
  const out = JSON.parse(json.stdout);
  assert.deepEqual(out.top.map((d) => [d.file, d.words]), [[file('long.json'), 900], [file('moorings.json'), 300]]);
  assert.equal(out.total.docs, 4);
  assert.equal(out.total.words, 1510);
  assert.equal(out.docs, undefined);

  const one = await call(['stats', '--top', '5', file('short.json')]);
  assert.equal(one.status, 0, one.stderr);
  assert.match(one.stdout, /short\.json: 10 words, 1 min read, 1 block\n/);

  for (const bad of ['0', '-1', '1.5', 'two']) {
    const r = await call(['stats', `--top=${bad}`, dir]);
    assert.equal(r.status, 2, `--top=${bad}`);
    assert.equal(r.stdout, '');
  }
});

test('stats --top with --sections lists each top doc\'s sections under it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-top-sections-'));
  const big = path.join(dir, 'big.json');
  fs.writeFileSync(big, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Tides' }, { type: 'paragraph', text: words(19) }] }));
  fs.writeFileSync(path.join(dir, 'small.json'), JSON.stringify(doc(3)));

  const r = await call(['stats', '--top', '1', '--sections', dir]);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n');
  assert.deepEqual(lines.slice(0, 2), [`${big}: 20 words, 1 min read, 2 blocks`, '  Tides: 20 words, 1 min read, 2 blocks']);
  assert.match(lines[2], /^total: 2 docs, 3 blocks/);
});
