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

test('upgrade -o and stdout leave a doc with a repeated key as it is, naming its line and column, and write nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-upgrade-lossy-'));
  const file = path.join(dir, 'twice.json');
  const row = '    { "type": "heading", "level": 2, "text": "Harbour", "text": "notes" }';
  fs.writeFileSync(file, `{\n  "blocks": [\n${row}\n  ]\n}\n`);
  const at = `line 3, column ${row.lastIndexOf('"text"') + 1}`;
  const out = path.join(dir, 'out.json');

  const written = await call(['upgrade', file, '-o', out]);
  assert.equal(written.status, 2, written.stderr);
  assert.ok(written.stderr.startsWith(`${file}: left as it is, as a rewrite would change a value at ${at}`), written.stderr);
  assert.equal(fs.existsSync(out), false);

  const printed = await call(['upgrade', file]);
  assert.equal(printed.status, 2, printed.stderr);
  assert.ok(printed.stderr.includes(`would change a value at ${at}`), printed.stderr);
  assert.equal(printed.stdout, '');
});

test('upgrade prints a line separator in the text as \\u2028, not raw', async () => {
  const r = await call(['upgrade'], JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Harbour\u2028notes' }] }));
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes('Harbour\\u2028notes'), r.stdout);
  assert.equal(r.stdout.includes('\u2028'), false);
  assert.ok(JSON.stringify(JSON.parse(r.stdout)).includes('Harbour\u2028notes'), r.stdout);
});

test('upgrade -o writes a clean old doc byte for byte as --write does', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-upgrade-lossy-'));
  const file = path.join(dir, 'old.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Harbour notes' }, { type: 'code', code: 'echo moor' }] }));
  const out = path.join(dir, 'out.json');

  const written = await call(['upgrade', file, '-o', out]);
  assert.equal(written.status, 0, written.stderr);
  const rewritten = await call(['upgrade', file, '--write']);
  assert.equal(rewritten.status, 0, rewritten.stderr);
  assert.equal(fs.readFileSync(out, 'utf8'), fs.readFileSync(file, 'utf8'));
});
