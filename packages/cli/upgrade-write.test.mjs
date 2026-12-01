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

test('upgrade --check names only the folder doc with old names and exits 1; --write rewrites it and a second --check exits 0', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-upgrade-write-'));
  const old = path.join(dir, 'old.json');
  const current = path.join(dir, 'current.json');
  fs.writeFileSync(old, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Harbour notes' }, { type: 'code', code: 'echo moor' }] }));
  const currentText = '{"blocks":[{"type":"code","value":"echo moor"}]}';
  fs.writeFileSync(current, currentText);
  const oldText = fs.readFileSync(old, 'utf8');

  const check = await call(['upgrade', '--check', dir]);
  assert.equal(check.status, 1, check.stderr);
  assert.equal(check.stdout, `${old}: old names\n${old}: /blocks/0: text -> content\n${old}: /blocks/1: code -> value\n`);
  assert.equal(fs.readFileSync(old, 'utf8'), oldText);

  const write = await call(['upgrade', dir, '--write']);
  assert.equal(write.status, 0, write.stderr);
  assert.equal(write.stdout, `${old}: upgraded\n`);
  assert.match(write.stderr, /\/blocks\/0: text -> content\n/);
  assert.match(write.stderr, /\/blocks\/1: code -> value\n/);
  const doc = JSON.parse(fs.readFileSync(old, 'utf8'));
  assert.deepEqual(doc.blocks[1], { type: 'code', value: 'echo moor' });
  assert.equal(fs.readFileSync(current, 'utf8'), currentText);

  const again = await call(['upgrade', '--check', dir]);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.stdout, '');
  assert.equal(fs.readFileSync(current, 'utf8'), currentText);
});

test('upgrade --write refuses stdin, -o and --check, and plain upgrade still takes one file', async () => {
  for (const [args, words] of [
    [['upgrade', '--write'], '--write rewrites files'],
    [['upgrade', 'a.json', '--write', '--check'], 'give --write or --check, not both'],
    [['upgrade', 'a.json', '--check', '-o', 'b.json'], 'take no -o or --json'],
    [['upgrade', 'a.json', 'b.json'], 'upgrade takes one file'],
  ]) {
    const r = await call(args, '[]');
    assert.equal(r.status, 2, args.join(' '));
    assert.ok(r.stderr.includes(words), r.stderr);
  }
});

test('upgrade --write lays out the file as format does, so format --check passes and \\u202e stays escaped', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-upgrade-write-'));
  const file = path.join(dir, 'bidi.json');
  fs.writeFileSync(file, '{"blocks":[{"type":"heading","level":2,"text":"Harbour \\u202e notes"}]}');

  const write = await call(['upgrade', file, '--write']);
  assert.equal(write.status, 0, write.stderr);
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.includes('\\u202e'), text);
  assert.ok(!text.includes('\u202e'), text);
  assert.deepEqual(JSON.parse(text).blocks[0].content, [{ type: 'text', value: 'Harbour \u202e notes' }]);

  const format = await call(['format', '--check', file]);
  assert.equal(format.status, 0, format.stdout + format.stderr);
});
