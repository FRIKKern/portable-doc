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

const harbour = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour notes' },
    { type: 'callout', title: 'Map', slots: { body: [{ type: 'image', src: 'map.png', alt: 'Harbour map' }] } },
  ],
};
const visits = { blocks: [{ type: 'paragraph', text: 'Moorings are free on Sundays.' }] };

test('find --type lists every block of that type in a folder, nested ones too, with no words', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'find-type-'));
  fs.writeFileSync(path.join(dir, 'harbour.json'), JSON.stringify(harbour));
  fs.writeFileSync(path.join(dir, 'visits.json'), JSON.stringify(visits));
  const file = path.join(dir, 'harbour.json');

  const text = await call(['find', '--type', 'image', dir]);
  assert.equal(text.status, 0, text.stderr);
  assert.equal(text.stdout.split('\n').filter(Boolean).length, 1);
  assert.ok(text.stdout.startsWith(`${file}  /blocks/1/slots/body/0  image`), text.stdout);

  const json = await call(['find', '--json', '--type', 'image', dir]);
  assert.equal(json.status, 0, json.stderr);
  const rows = JSON.parse(json.stdout);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].file, rows[0].path, rows[0].type], [file, '/blocks/1/slots/body/0', 'image']);

  const words = await call(['find', '--type', 'paragraph', 'moorings', dir]);
  assert.equal(words.status, 0, words.stderr);
  assert.match(words.stdout, /visits\.json {2}\/blocks\/0 {2}paragraph {2}Moorings are free on Sundays\.\n$/);

  const none = await call(['find', '--type', 'table', dir]);
  assert.equal(none.status, 1);
  assert.equal(none.stdout, '');

  const typo = await call(['find', '--type', 'imgae', dir]);
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /imgae/);
  assert.match(typo.stderr, /Did you mean image\?/);
  fs.rmSync(dir, { recursive: true });
});
