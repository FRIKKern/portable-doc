// The playground Outline's Numbered: headingsOf numbers each heading 1, 1.1, 1.2, 2 from the top
// level present, the same numbers `portable-doc outline --numbered` prints.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../packages/cli/index.js';
import { headingsOf } from './playground/outline.js';

const STARTER = fileURLToPath(new URL('./playground/starter.json', import.meta.url));

async function outlineJson(file) {
  const out = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const status = await main(['outline', '--json', '--numbered', file], io);
  assert.deepEqual([status, out.stderr], [0, '']);
  return JSON.parse(out.stdout);
}

test('headingsOf the starter doc numbers its headings as outline --numbered does', async () => {
  const headings = headingsOf(JSON.parse(fs.readFileSync(STARTER, 'utf8')));
  assert.ok(headings.length > 1, 'the starter doc has headings to number');
  const printed = await outlineJson(STARTER);
  assert.deepEqual(headings.map((h) => [h.text, h.number]), printed.map((h) => [h.text, h.number]));
});

test('h2, h3, h3, h2 numbers 1, 1.1, 1.2, 2; a doc starting at h3 counts from it; a bare array numbers the same', () => {
  const blocks = [
    { type: 'h2', text: 'Harbour' },
    { type: 'h3', text: 'Tides' },
    { type: 'h3', text: 'Fuel' },
    { type: 'h2', text: 'Moorings' },
  ];
  assert.deepEqual(headingsOf({ blocks }).map((h) => h.number), ['1', '1.1', '1.2', '2']);
  assert.deepEqual(headingsOf(blocks).map((h) => h.number), ['1', '1.1', '1.2', '2']);
  const fromH3 = [{ type: 'h3', text: 'Tides' }, { type: 'h4', text: 'Noon' }, { type: 'h3', text: 'Fuel' }];
  assert.deepEqual(headingsOf({ blocks: fromH3 }).map((h) => h.number), ['1', '1.1', '2']);
});
