// render --read-back: the output is written as always, then read back as import reads that format, and each
// top-level block that came back another type, lost words or was not found is listed on stderr, exit 3.
// Synthetic docs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { changeLine, readBack } from './read-back.js';

const bin = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const text = (value) => [{ type: 'text', value }];
const para = (id, value) => ({ id, type: 'paragraph', content: text(value) });
const KEPT = [
  { id: 'top', type: 'heading', level: 1, content: text('Harbour guide') },
  para('pack', 'Pack water and rope.'),
  { id: 'tide', type: 'callout', tone: 'warning', title: 'Tide', content: text('The tide turns at noon.') },
  { id: 'fees', type: 'table', head: [text('Berth'), text('Fee')], rows: [[text('North pier'), text('12')]] },
];
const TABS = { id: 'setup', type: 'tabs', tabs: [{ label: 'Mac', blocks: [para('mac', 'Open the app.')] }, { label: 'Windows', blocks: [para('win', 'Run the installer.')] }] };
const MIXED = { title: 'Harbour', blocks: [KEPT[0], KEPT[1], KEPT[2], TABS, KEPT[3], para('end', 'Last words.')] };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-read-back-'));
const render = (doc, ...args) => {
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(doc));
  return spawnSync(process.execPath, [bin, 'render', 'guide.json', ...args], { cwd: dir, encoding: 'utf8' });
};

test('--format rst --read-back lists the tabs rst cannot keep, keeps the output as written and exits 3', () => {
  const plain = render(MIXED, '--format', 'rst');
  assert.equal(plain.status, 0, plain.stderr);
  const r = render(MIXED, '--format', 'rst', '--read-back');
  assert.equal(r.status, 3, r.stderr);
  assert.equal(r.stdout, plain.stdout);
  assert.equal(r.stderr, 'guide.json: /blocks/3: tabs -> paragraph, 0 words lost\n');
});

test('a doc rst keeps whole (a heading, a paragraph, a callout and a table) exits 0 with nothing on stderr', () => {
  const r = render({ title: 'Harbour', blocks: KEPT }, '--format', 'rst', '--read-back');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  assert.match(r.stdout, /\.\. warning::/);
});

test('--read-back with a format import cannot read is a usage error naming those it can', () => {
  const r = render(MIXED, '--format', 'pptx', '--read-back', '-o', path.join(dir, 'deck.pptx'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--read-back is for a format import reads back, html, markdown, .*rst, .* or ipynb; pptx has no reader/);
  assert.equal(fs.existsSync(path.join(dir, 'deck.pptx')), false);
});

test('a block nothing came back for is not found, with all its words lost', () => {
  const changed = readBack({ blocks: [para('only', 'Pack water.')] }, 'markdown', '');
  assert.deepEqual(changed, [{ path: '/blocks/0', from: 'paragraph', to: null, lost: 2 }]);
  assert.equal(changeLine(changed[0]), '/blocks/0: paragraph -> not found, 2 words lost');
});

test('a word is counted by its letters and numbers, the punctuation at its ends set aside', () => {
  assert.deepEqual(readBack({ blocks: [para('p', '¡Pack! water… — 3rd')] }, 'markdown', '"Pack" water. 3rd!'), []);
  assert.deepEqual(readBack({ blocks: [para('p', '«Pack» water!! (rope)… 𝒜b!')] }, 'markdown', 'Pack water rope'), [
    { path: '/blocks/0', from: 'paragraph', to: 'paragraph', lost: 1 },
  ]);
});

test('a word holding a long run of punctuation is counted in linear time, in the doc and in what came back', () => {
  const word = `a${'!'.repeat(100_000)}a`;
  assert.deepEqual(
    underBudget(250, () => readBack({ blocks: [para('p', word)] }, 'markdown', '')),
    [{ path: '/blocks/0', from: 'paragraph', to: null, lost: 1 }],
  );
  assert.deepEqual(
    underBudget(250, () => readBack({ blocks: [para('p', 'Pack')] }, 'text', `Pack ${word}`)),
    [],
  );
});
