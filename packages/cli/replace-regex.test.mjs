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

const doc = (text) => ({ blocks: [{ type: 'paragraph', id: 'v2-x', content: [{ type: 'text', value: text }] }] });
const value = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).blocks[0].content[0].value;

function withDoc(text, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replace-regex-'));
  const file = path.join(dir, 'a.json');
  fs.writeFileSync(file, JSON.stringify(doc(text)));
  return fn(dir, file).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('replace --regex puts $1 groups into each match and --write rewrites them', () =>
  withDoc('see v2.x and v3.x', async (dir, file) => {
    const dry = await call(['replace', '--regex', 'v(\\d+)\\.x', 'v$1.0', dir]);
    assert.equal(dry.status, 1, dry.stderr);
    assert.equal(dry.stdout, `${file}: /blocks/0: see v2.x and v3.x -> see v2.0 and v3.x\n` + `${file}: /blocks/0: see v2.x and v3.x -> see v2.x and v3.0\n`);
    assert.equal(value(file), 'see v2.x and v3.x');

    const write = await call(['replace', '--regex', 'v(\\d+)\\.x', 'v$1.0', dir, '--write']);
    assert.equal(write.status, 0, write.stderr);
    assert.equal(write.stdout, `${file}: replaced 2\n`);
    assert.equal(value(file), 'see v2.0 and v3.0');
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).blocks[0].id, 'v2-x');
  }));

test('replace --regex fills in named groups with $<name>', () =>
  withDoc('due 2026-12-01, paid 2026-11-30', async (_, file) => {
    const write = await call(['replace', '--regex', '(?<y>\\d{4})-(?<m>\\d\\d)-(?<d>\\d\\d)', '$<d>.$<m>.$<y>', file, '--write']);
    assert.equal(write.status, 0, write.stderr);
    assert.equal(value(file), 'due 01.12.2026, paid 30.11.2026');
  }));

test('replace --regex refuses a pattern that does not compile, one that matches empty text, and --word', async () => {
  const input = JSON.stringify(doc('aaa'));
  const bad = await call(['replace', '--regex', '(', 'b'], input);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--regex: /);

  const empty = await call(['replace', '--regex', 'a*', 'b'], input);
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /matches empty text/);

  const word = await call(['replace', '--regex', 'a', 'b', '--word'], input);
  assert.equal(word.status, 2);
  assert.match(word.stderr, /--word cannot go with --regex/);
});
