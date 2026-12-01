import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from './index.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Not laid out as format writes it, so a lenient read would rewrite it.
const text = '{"title": "Menu",\n"blocks": [{"type": "heading", "level": 2, "text": "Café"}]}\n';
const column = text.split('\n')[1].indexOf('é') + 1;
const words = `is not UTF-8 (byte 0xE9 at line 2, column ${column}); save it as UTF-8`;
const lines = (out) => out.split('\n');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-utf8-'));
const write = (base, bytes) => {
  const file = path.join(dir, base);
  fs.writeFileSync(file, bytes);
  return file;
};

test('a Latin-1 doc is refused by name, with the bad byte and its line and column', async () => {
  const file = write('latin1.json', Buffer.from(text, 'latin1'));
  const r = await call(['validate', file]);
  assert.equal(r.status, 2);
  assert.ok(lines(r.stderr).includes(`${file}: ${words}`), r.stderr);
});

test('format --write refuses a Latin-1 doc and leaves its bytes as they were', async () => {
  const bytes = Buffer.from(text, 'latin1');
  const file = write('latin1-format.json', bytes);
  const r = await call(['format', '--write', file]);
  assert.equal(r.status, 2);
  assert.ok(lines(r.stderr).includes(`${file}: ${words}`), r.stderr);
  assert.deepEqual(fs.readFileSync(file), bytes);
});

test('Latin-1 bytes on stdin are refused the same way', () => {
  const r = spawnSync(process.execPath, [bin, 'validate', '-'], { input: Buffer.from(text, 'latin1'), encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.ok(lines(r.stderr).includes(`<stdin>: ${words}`), r.stderr);
});

test('UTF-16LE without a byte order mark gets the UTF-16 words, not a bad-JSON error', async () => {
  const file = write('utf16-no-bom.json', Buffer.from(text, 'utf16le'));
  const r = await call(['validate', file]);
  assert.equal(r.status, 2);
  assert.ok(lines(r.stderr).includes(`${file}: is UTF-16; save it as UTF-8`), r.stderr);
});

test('the same doc as UTF-8, with or without a byte order mark, validates', async () => {
  for (const [base, bytes] of [['bom.json', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)])], ['plain.json', Buffer.from(text)]]) {
    const r = await call(['validate', write(base, bytes)]);
    assert.deepEqual([r.status, r.stderr], [0, ''], base);
  }
});
