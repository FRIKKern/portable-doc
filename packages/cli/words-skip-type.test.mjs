import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// A paragraph, a code block, and a section holding a terminal whose own blocks hold more code words.
const doc = {
  blocks: [
    { type: 'paragraph', text: 'the harbour' },
    { type: 'code', code: 'npm install harbour' },
    { type: 'section', blocks: [{ type: 'terminal', blocks: [{ type: 'paragraph', text: 'npm run build' }] }] },
  ],
};

test('words --skip-type leaves the named block types, and every block inside them, out of the list', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'words-skip-'));
  const file = path.join(dir, 'a.json');
  fs.writeFileSync(file, JSON.stringify(doc));

  const all = await call(['words', '--json', file]);
  assert.equal(all.status, 0, all.stderr);
  const words = JSON.parse(all.stdout).map((r) => r.word);
  for (const w of ['npm', 'install', 'run', 'build']) assert.ok(words.includes(w), `${w} is listed without --skip-type`);

  const skipped = await call(['words', '--json', file, '--skip-type', 'code,terminal']);
  assert.equal(skipped.status, 0, skipped.stderr);
  assert.deepEqual(JSON.parse(skipped.stdout), [
    { word: 'harbour', count: 1, places: [{ file, path: '/blocks/0' }] },
    { word: 'the', count: 1, places: [{ file, path: '/blocks/0' }] },
  ]);

  const typo = await call(['words', file, '--skip-type', 'cod']);
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /unknown block type "cod"/);
  assert.match(typo.stderr, /Did you mean code\?/);
  fs.rmSync(dir, { recursive: true });
});
