// SPDX-License-Identifier: Apache-2.0
// portable-doc duplicates: texts copied across docs, word for word or nearly, grouped with where each copy lives.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { duplicateGroups } from './commands/duplicates.js';
import { main } from './index.js';

const WARNING = 'Before you upgrade the harbour server, stop every running job, take a full backup of the moorings database, check that the backup opens, and only then run the upgrade script.';
const SHORT = 'The fuel dock opens at six every day of the week.';
// 120 words, then the same with two words far apart changed: 112 of 124 word 3-grams shared, 0.90.
const LONG = Array.from({ length: 120 }, (_, i) => `${['tide', 'moon', 'berth', 'rope', 'keel', 'mast'][i % 6]}${i}`).join(' ');
const DRIFTED = LONG.replace('rope3 ', 'cable3 ').replace('berth80 ', 'slip80 ');
const p = (text) => ({ type: 'paragraph', text });
const DOCS = {
  'a.json': { title: 'A', blocks: [p(WARNING), p(SHORT), p(LONG)] },
  'b.json': { title: 'B', blocks: [{ type: 'callout', tone: 'warning', content: [{ type: 'text', value: WARNING }] }, p(SHORT)] },
  'c.json': { title: 'C', blocks: [{ type: 'list', items: ['Unpack it', WARNING] }] },
  'd.json': { title: 'D', blocks: [p(DRIFTED)] },
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'duplicates-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
fs.mkdirSync(path.join(tmp, '.git'));
fs.mkdirSync(path.join(tmp, 'docs'));
for (const [name, d] of Object.entries(DOCS)) fs.writeFileSync(path.join(tmp, 'docs', name), `${JSON.stringify(d, null, 2)}\n`);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(tmp);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

test('a 30-word warning copied into three docs is one exact group of three', async () => {
  assert.equal(WARNING.split(' ').length, 30);
  const r = await call(['duplicates', 'docs', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const groups = JSON.parse(r.stdout);
  assert.deepEqual(groups[0], { similarity: 1, copies: [{ file: 'docs/a.json', path: '/blocks/0' }, { file: 'docs/b.json', path: '/blocks/0' }, { file: 'docs/c.json', path: '/blocks/0/items/1' }] });
  const text = await call(['duplicates', 'docs']);
  assert.match(text.stdout, /^3 copies, identical\n {2}docs\/a\.json: \/blocks\/0 {2}Before you upgrade the harbour server, stop every…\n/);
  assert.match(text.stdout, /docs\/c\.json: \/blocks\/0\/items\/1 {2}Before/);
});

test('a copy with two words changed joins at similarity 0.9, its differing words shown', async () => {
  const r = await call(['duplicates', 'docs', '--json']);
  const near = JSON.parse(r.stdout).find((g) => g.copies.some((c) => c.file === 'docs/d.json'));
  assert.deepEqual(near, { similarity: 0.9, copies: [{ file: 'docs/a.json', path: '/blocks/2' }, { file: 'docs/d.json', path: '/blocks/0' }] });
  const text = await call(['duplicates', 'docs']);
  assert.match(text.stdout, /2 copies, similarity 0\.90\n {2}docs\/a\.json: \/blocks\/2 {2}tide0 moon1 berth2 rope3[^\n]*…\n {2}docs\/d\.json: \/blocks\/0 {2}tide0 moon1 berth2 cable3[^\n]*… {2}\(differs: -rope3 -berth80 \+cable3 \+slip80\)\n/);
  const strict = JSON.parse((await call(['duplicates', 'docs', '--json', '--similarity', '1'])).stdout);
  assert.ok(!strict.some((g) => g.copies.some((c) => c.file === 'docs/d.json')), 'at 1 only exact copies group');
});

test('a 10-word sentence is left out at --min-words 20 and found at 5', async () => {
  const found = (groups) => groups.some((g) => g.copies.some((c) => c.path === '/blocks/1' && c.file === 'docs/b.json'));
  assert.equal(found(JSON.parse((await call(['duplicates', 'docs', '--json', '--min-words', '20'])).stdout)), false);
  assert.equal(found(JSON.parse((await call(['duplicates', 'docs', '--json', '--min-words', '5'])).stdout)), true);
});

test('text in one doc only, or found nowhere else, makes no group', async () => {
  const groups = duplicateGroups([{ file: 'x.json', doc: { blocks: [p(WARNING), p(WARNING)] } }, { file: 'y.json', doc: { blocks: [p(SHORT)] } }]);
  assert.deepEqual(groups, []);
  const r = await call(['duplicates', 'docs/c.json', 'docs/d.json']);
  assert.equal(r.stdout, 'no text of 20 words or more is in two docs\n');
});

test('2,000 docs finish under the CPU budget, never comparing every pair', () => {
  let seed = 7;
  const next = () => (seed = (seed * 48271) % 2147483647);
  const para = (n) => p(Array.from({ length: n }, () => `w${next() % 5000}`).join(' '));
  const docs = Array.from({ length: 2000 }, (_, i) => ({
    file: `d${i}.json`,
    doc: { blocks: [para(40), para(30), i % 10 === 0 ? p(WARNING) : para(25), { type: 'list', items: [para(22).text, para(22).text] }, i % 50 === 0 ? p(DRIFTED) : para(120)] },
  }));
  docs[1].doc.blocks.push(p(LONG));
  const groups = underBudget(6000, () => duplicateGroups(docs));
  assert.equal(groups.length, 2);
  assert.equal(groups[0].copies.length, 200);
  assert.equal(groups[1].copies.length, 41);
});
