// A clipped line in tree, codes, diff and format --check ends at a whole grapheme: a flag or a
// family emoji at the edge is kept whole or left out, never cut to a lone regional letter or a
// man followed by a joiner.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { firstDiff } from './format-diff.js';
import { main } from './index.js';
import { clip } from './words.js';

const FLAGS = '🇳🇴🇸🇪🇩🇰';
const FAMILY = '👨‍👩‍👧';
// Regional letters come in pairs; an odd run anywhere means a flag was cut.
const loneLetter = (s) => (s.match(/\p{Regional_Indicator}+/gu) ?? []).some((run) => [...run].length % 2 === 1);

test('clip ends with a whole flag then …, never a lone regional letter', () => {
  assert.equal(clip(`${'a'.repeat(56)}${FLAGS}`, 60), `${'a'.repeat(56)}🇳🇴…`);
  // 58 letters leave 2 units, half a flag: the flag is left out whole.
  const cut = clip(`${'a'.repeat(58)}🇳🇴🇸🇪`, 60);
  assert.equal(cut, `${'a'.repeat(58)}…`);
  assert.ok(!loneLetter(cut));
});

test('clip drops a family emoji across the cut whole, not a man and a joiner', () => {
  const cut = clip(`${'a'.repeat(55)}${FAMILY} home`, 60);
  assert.equal(cut, `${'a'.repeat(55)}…`);
  assert.doesNotMatch(cut, /‍/);
  assert.equal(clip(`${'a'.repeat(52)}${FAMILY} home`, 60), `${'a'.repeat(52)}${FAMILY}…`);
});

test('clip leaves text under the limit as it is', () => {
  assert.equal(clip(`${'a'.repeat(52)}${FAMILY}`, 60), `${'a'.repeat(52)}${FAMILY}`);
});

test('firstDiff cuts an 80-plus character line ending in flags at whole flags', () => {
  const d = firstDiff(`${'x'.repeat(78)}${FLAGS}🇫🇮\n`, '{\n');
  assert.equal(d.have, `${'x'.repeat(78)}🇳🇴…`);
  assert.ok(!loneLetter(d.have));
});

test('tree on a doc with a flag at the cut prints no lone regional letter', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-clip-graphemes-'));
  const file = path.join(dir, 'flags.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: `${'a'.repeat(38)}${FLAGS}` }] }));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['tree', file], io), 0, r.stderr);
  assert.equal(r.stdout, `heading  /blocks/0  ${'a'.repeat(38)}…\n`);
  assert.ok(!loneLetter(r.stdout));
});
