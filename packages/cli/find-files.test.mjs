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

const harbour = {
  blocks: [
    { type: 'heading', level: 2, text: 'Fuel dock' },
    { type: 'callout', title: 'Hours', slots: { body: [{ type: 'paragraph', text: 'The fuel dock opens at six.' }] } },
  ],
};
const visits = { blocks: [{ type: 'paragraph', text: 'Call the FUEL dock on channel 9.' }] };
const moorings = { blocks: [{ type: 'paragraph', text: 'Moorings are free on Sundays.' }] };

test('find --files prints each matching file once with its block count, in file-name order', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'find-files-'));
  // Written out of name order, so the order printed comes from the sort.
  fs.writeFileSync(path.join(dir, 'c-moorings.json'), JSON.stringify(moorings));
  fs.writeFileSync(path.join(dir, 'b-visits.json'), JSON.stringify(visits));
  fs.writeFileSync(path.join(dir, 'a-harbour.json'), JSON.stringify(harbour));
  const a = path.join(dir, 'a-harbour.json');
  const b = path.join(dir, 'b-visits.json');

  const text = await call(['find', 'fuel dock', dir, '--files']);
  assert.equal(text.status, 0, text.stderr);
  assert.equal(text.stdout, `${a}\t2 blocks\n${b}\t1 block\n`);

  const typed = await call(['find', 'fuel dock', dir, '--files', '--type', 'paragraph']);
  assert.equal(typed.status, 0, typed.stderr);
  assert.equal(typed.stdout, `${a}\t1 block\n${b}\t1 block\n`);

  const json = await call(['find', '--files', '--json', 'fuel dock', dir]);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), [
    { file: a, blocks: 2 },
    { file: b, blocks: 1 },
  ]);

  const regex = await call(['find', '--files', '--regex', 'moorings|ferry', dir]);
  assert.equal(regex.status, 0, regex.stderr);
  assert.equal(regex.stdout, `${path.join(dir, 'c-moorings.json')}\t1 block\n`);

  const none = await call(['find', '--files', 'ferry', dir]);
  assert.equal(none.status, 1);
  assert.equal(none.stdout, '');
  assert.equal(none.stderr, '');
  fs.rmSync(dir, { recursive: true });
});
