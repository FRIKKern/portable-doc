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

const guide = {
  blocks: [
    { type: 'paragraph', text: 'Check the tide before you start.' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', text: 'Install at low tide.' },
    { type: 'heading', level: 2, text: 'Use it' },
    { type: 'paragraph', text: 'Use it when the tide turns.' },
  ],
};

test('find ends each line with the heading the block sits under, and --json carries it as under', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'find-under-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify(guide));

  const text = await call(['find', 'tide', dir]);
  assert.equal(text.status, 0, text.stderr);
  assert.equal(
    text.stdout,
    `${file}  /blocks/0  paragraph  Check the tide before you start.\n` +
      `${file}  /blocks/2  paragraph  Install at low tide.  (under Install)\n` +
      `${file}  /blocks/4  paragraph  Use it when the tide turns.  (under Use it)\n`,
  );

  const json = await call(['find', '--json', 'tide', dir]);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(
    JSON.parse(json.stdout).map((r) => [r.path, r.under]),
    [
      ['/blocks/0', null],
      ['/blocks/2', 'Install'],
      ['/blocks/4', 'Use it'],
    ],
  );

  const heading = await call(['find', '--type', 'heading', 'use', dir]);
  assert.equal(heading.status, 0, heading.stderr);
  assert.equal(heading.stdout, `${file}  /blocks/3  heading  Use it  (under Use it)\n`);

  const regex = await call(['find', '--regex', 'low\\s+tide', dir]);
  assert.equal(regex.status, 0, regex.stderr);
  assert.equal(regex.stdout, `${file}  /blocks/2  paragraph  Install at low tide.  (under Install)\n`);

  const files = await call(['find', '--files', 'tide', dir]);
  assert.equal(files.stdout, `${file}\t3 blocks\n`);
  fs.rmSync(dir, { recursive: true });
});
