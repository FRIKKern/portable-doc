import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// a.json: one paragraph. b.json: Café in a callout's body; the callout's own text is its label, Info.
const a = { blocks: [{ type: 'paragraph', text: 'Harbour harbour harbor' }] };
const b = { blocks: [{ type: 'callout', slots: { body: [{ type: 'paragraph', text: 'Café' }] } }] };

test('words lists each word once with its count and first place; --not-in, --min and --json', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'words-'));
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(a));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(b));
  const fa = path.join(dir, 'a.json');
  const fb = path.join(dir, 'b.json');

  const all = await call(['words', dir]);
  assert.equal(all.status, 0, all.stderr);
  assert.equal(all.stdout, [`2  harbour  ${fa}:/blocks/0`, `1  café  ${fb}:/blocks/0/slots/body/0`, `1  harbor  ${fa}:/blocks/0`, `1  info  ${fb}:/blocks/0`, ''].join('\n'));

  const list = path.join(dir, 'words.txt');
  fs.writeFileSync(list, '# project words\nHarbour\n\ncafé\ninfo\n');
  const notIn = await call(['words', dir, '--not-in', list]);
  assert.equal(notIn.status, 1, notIn.stderr);
  assert.equal(notIn.stdout, `1  harbor  ${fa}:/blocks/0\n`);

  const min = await call(['words', '--min', '2', dir]);
  assert.equal(min.status, 0, min.stderr);
  assert.equal(min.stdout, `2  harbour  ${fa}:/blocks/0\n`);

  const json = await call(['words', '--json', fb]);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), [
    { word: 'café', count: 1, places: [{ file: fb, path: '/blocks/0/slots/body/0' }] },
    { word: 'info', count: 1, places: [{ file: fb, path: '/blocks/0' }] },
  ]);

  const clean = await call(['words', fa, '--not-in', list, '--min', '2']);
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.stdout, '');

  const badMin = await call(['words', '--min', '0', dir]);
  assert.equal(badMin.status, 2);
  assert.match(badMin.stderr, /--min takes a whole number/);
  fs.rmSync(dir, { recursive: true });
});
