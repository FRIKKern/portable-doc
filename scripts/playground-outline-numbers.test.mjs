// The playground Outline's Numbered box: headingsOf numbers each heading as `portable-doc outline
// --numbered` does, 1, 1.1, 1.2, 2, counted from the top level present.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../packages/cli/index.js';
import { headingsOf } from './playground/outline.js';

const STARTER = fileURLToPath(new URL('./playground/starter.json', import.meta.url));

async function outlineNumbers(file) {
  const out = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const status = await main(['outline', '--json', '--numbered', file], io);
  assert.deepEqual([status, out.stderr], [0, '']);
  return JSON.parse(out.stdout).map((h) => [h.path, h.number]);
}

const numbers = (doc) => headingsOf(doc).map((h) => h.number);

test('headingsOf numbers the starter doc as outline --numbered does', async () => {
  const headings = headingsOf(JSON.parse(fs.readFileSync(STARTER, 'utf8')));
  assert.ok(headings.length > 1, 'the starter doc has headings to number');
  assert.deepEqual(headings.map((h) => [h.path, h.number]), await outlineNumbers(STARTER));
});

test('h2, h3, h3, h2 numbers 1, 1.1, 1.2, 2; a doc starting at h3 counts from it; a bare array numbers the same', () => {
  const blocks = [
    { type: 'h2', text: 'Harbour' },
    { type: 'h3', text: 'Tides' },
    { type: 'heading', level: 3, text: 'Fuel' },
    { type: 'h2', text: 'Moorings' },
  ];
  assert.deepEqual(numbers({ blocks }), ['1', '1.1', '1.2', '2']);
  assert.deepEqual(numbers(blocks), ['1', '1.1', '1.2', '2']);
  assert.deepEqual(numbers({ blocks: [{ type: 'h3', text: 'Fuel' }, { type: 'h4', text: 'Diesel' }, { type: 'h3', text: 'Water' }] }), ['1', '1.1', '2']);
  assert.deepEqual(numbers({ blocks: [{ type: 'h1', text: 'Guide' }, { type: 'h3', text: 'Deep' }] }), ['1', '1.0.1'], 'a skipped level counts 0');
  assert.deepEqual(numbers({ blocks: [] }), []);
});
