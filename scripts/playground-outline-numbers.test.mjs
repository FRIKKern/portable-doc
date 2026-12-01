// The playground Outline's Numbered box: headingsOf numbers each heading 1, 1.1, 1.2, 2 from the top
// level present, the same numbers `portable-doc outline --numbered` prints.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../packages/cli/index.js';
import { headingsOf } from './playground/outline.js';

const STARTER = fileURLToPath(new URL('./playground/starter.json', import.meta.url));

async function outlineNumbered(file) {
  const out = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const status = await main(['outline', '--numbered', '--json', file], io);
  assert.deepEqual([status, out.stderr], [0, '']);
  return JSON.parse(out.stdout);
}

const numbersOf = (headings) => headings.map((h) => [h.path, h.number]);

test('headingsOf numbers the starter doc as outline --numbered does', async () => {
  const headings = headingsOf(JSON.parse(fs.readFileSync(STARTER, 'utf8')));
  assert.ok(headings.length > 1, 'the starter doc has headings to number');
  assert.deepEqual(numbersOf(headings), numbersOf(await outlineNumbered(STARTER)));
});

test('headingsOf numbers h2, h3, h3, h2 as 1, 1.1, 1.2, 2', () => {
  const doc = {
    blocks: [
      { type: 'h2', text: 'Harbour' },
      { type: 'section', blocks: [{ type: 'h3', text: 'Tides' }, { type: 'heading', level: 3, text: 'Fuel' }] },
      { type: 'h2', text: 'Weather' },
    ],
  };
  assert.deepEqual(headingsOf(doc).map((h) => h.number), ['1', '1.1', '1.2', '2']);
});

test('headingsOf counts from a doc that starts at h3, and numbers a bare blocks array the same', () => {
  const blocks = [{ type: 'h3', text: 'Fuel' }, { type: 'h4', text: 'Diesel' }, { type: 'h3', text: 'Water' }];
  assert.deepEqual(headingsOf({ blocks }).map((h) => h.number), ['1', '1.1', '2']);
  assert.deepEqual(headingsOf(blocks).map((h) => h.number), ['1', '1.1', '2']);
});
