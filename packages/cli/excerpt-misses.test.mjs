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

test('excerpt exits 2 for a --section the doc has not and for a file that is not a doc', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excerpt-misses-'));
  const guide = path.join(dir, 'guide.json');
  const other = path.join(dir, 'other.json');
  const para = (text) => ({ type: 'paragraph', text });
  fs.writeFileSync(guide, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Install' }, para('Run the installer.'), { type: 'heading', level: 2, text: 'Use' }, para('Open the app.')] }));
  fs.writeFileSync(other, JSON.stringify({ title: 'x' }));

  const miss = await call(['excerpt', guide, '--section', 'instal']);
  assert.equal(miss.status, 2);
  assert.equal(miss.stdout, '');
  assert.equal(miss.stderr, `${guide}: no section "instal", did you mean "install"?; sections: "install", "use"\n`);

  const hash = await call(['excerpt', guide, '--section', '#use']);
  assert.equal(hash.status, 0, hash.stderr);
  assert.equal(hash.stdout, 'Open the app.\n');

  const notDoc = await call(['excerpt', other]);
  assert.equal(notDoc.status, 2);
  assert.equal(notDoc.stdout, '');
  assert.equal(notDoc.stderr, `${other}: not a doc: a blocks array or { "blocks": [...] }\n`);
  fs.rmSync(dir, { recursive: true });
});
