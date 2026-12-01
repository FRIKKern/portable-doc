// The playground Outline's Numbered box: headingsOf gives each heading the section number
// `portable-doc outline --numbered` prints for it, counted from the top level present.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../packages/cli/index.js';
import { numbers } from '../packages/cli/commands/outline.js';
import { headingsOf } from './playground/outline.js';

const STARTER = fileURLToPath(new URL('./playground/starter.json', import.meta.url));

async function outlineNumbered(file) {
  const out = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const status = await main(['outline', '--numbered', '--json', file], io);
  assert.deepEqual([status, out.stderr], [0, '']);
  return JSON.parse(out.stdout);
}

const numbersOf = (doc) => headingsOf(doc).map((h) => h.number);
const doc = (...types) => ({ blocks: types.map((type, i) => ({ type, text: `Heading ${i}` })) });

test('headingsOf numbers the starter doc as outline --numbered does', async () => {
  const headings = headingsOf(JSON.parse(fs.readFileSync(STARTER, 'utf8')));
  assert.ok(headings.length > 1, 'the starter doc has headings to number');
  const printed = await outlineNumbered(STARTER);
  assert.deepEqual(headings.map((h) => [h.path, h.number]), printed.map((h) => [h.path, h.number]));
});

test('headingsOf counts from the top level present, as numbers() does', () => {
  const cases = [
    [doc('h2', 'h3', 'h3', 'h2'), ['1', '1.1', '1.2', '2']],
    [doc('h3', 'h4', 'h3'), ['1', '1.1', '2']],
    [doc('h1', 'h3', 'h2', 'h1'), ['1', '1.0.1', '1.1', '2']],
    [{ blocks: [{ type: 'paragraph', text: 'Only words.' }] }, []],
  ];
  for (const [d, expected] of cases) {
    assert.deepEqual(numbersOf(d), expected);
    assert.deepEqual(numbersOf(d), numbers(headingsOf(d)), 'the same count as outline --numbered');
  }
});

test('a bare blocks array numbers the same as a doc object', () => {
  const d = doc('h2', 'h3', 'h2');
  assert.deepEqual(numbersOf(d.blocks), numbersOf(d));
  assert.deepEqual(numbersOf(d.blocks), ['1', '1.1', '2']);
});
