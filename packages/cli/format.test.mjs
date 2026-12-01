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

const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'The tide turns at noon.' }] }], title: 'Harbour' };
const laid = `${JSON.stringify(doc, null, 2)}\n`;

test('format --check lists unformatted files and --write fixes them', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-format-'));
  const minified = path.join(dir, 'min.json');
  const fine = path.join(dir, 'fine.json');
  fs.writeFileSync(minified, JSON.stringify(doc));
  fs.writeFileSync(fine, laid);
  const before = await call(['format', '--check', dir]);
  assert.equal(before.status, 1, before.stderr);
  assert.equal(before.stdout, `${minified}: not formatted\n  line 1: has ${JSON.stringify(doc).slice(0, 79)}… (no final newline), want {\n`);
  assert.equal(fs.readFileSync(minified, 'utf8'), JSON.stringify(doc), '--check changes nothing');
  const write = await call(['format', minified, '--write']);
  assert.equal(write.status, 0, write.stderr);
  assert.equal(write.stdout, `${minified}: formatted\n`);
  assert.equal(fs.readFileSync(minified, 'utf8'), laid, 'two-space JSON, a final newline, keys in their order');
  const after = await call(['format', '--check', minified, fine]);
  assert.deepEqual([after.status, after.stdout, after.stderr], [0, '', '']);
});

test('format prints one doc, refuses --write with --check or stdin, and names the line and column of bad JSON', async () => {
  assert.deepEqual(await call(['format'], JSON.stringify(doc)), { stdout: laid, stderr: '', status: 0 });
  for (const args of [['format', '--write', '--check', 'a.json'], ['format', '--write'], ['format', 'a.json', 'b.json']]) assert.equal((await call(args, '[]')).status, 2, args.join(' '));
  const bad = await call(['format', '--check'], '{\n  "blocks": nope\n}');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /^<stdin>: bad JSON at line 2, column 13: /);
});

test('format refuses, and leaves as it is, a file whose repeated key or inexact number a rewrite would change', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-format-'));
  const cases = [
    ['repeated.json', '{"blocks":[],"a":1,"a":2}', /line 1, column 20: the key "a" appears twice/],
    ['big.json', '{"blocks":[],"n":12345678901234567891}', /line 1, column 18: the number 12345678901234567891 cannot be kept exactly/],
  ];
  for (const [base, text, reason] of cases) {
    const file = path.join(dir, base);
    fs.writeFileSync(file, text);
    for (const flag of ['--write', '--check']) {
      const r = await call(['format', file, flag]);
      assert.equal(r.status, 2, `${base} ${flag}`);
      assert.equal(r.stdout, '');
      assert.match(r.stderr, reason);
      assert.equal(fs.readFileSync(file, 'utf8'), text, `${base} ${flag} leaves the file byte-identical`);
    }
  }
  const kept = '{"blocks":[],"x":1.0,"y":1e2,"z":0.1,"k":{"a":1},"j":{"a":2},"s":"\\"a\\": 1, \\"a\\": 2"}';
  const r = await call(['format'], kept);
  assert.equal(r.status, 0, r.stderr);
});
