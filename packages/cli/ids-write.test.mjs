import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ids-write-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const bare = { blocks: [{ type: 'heading', level: 2, content: [{ type: 'text', value: 'Harbour notes' }] }, { type: 'paragraph', content: [{ type: 'text', value: 'Moor\u2028at dusk.' }] }] };
const whole = '{"blocks":[{"type":"paragraph","id":"p","text":"Tide."}]}';
const repeat = { blocks: [{ type: 'paragraph', id: 'a', text: 'One.' }, { type: 'paragraph', id: 'a', text: 'Two.' }] };

test('ids --write gives ids in place across a folder, names only the file it changed, and leaves a complete doc byte for byte', () =>
  inTmp(async (dir) => {
    const [bareFile, wholeFile, repeatFile] = ['bare.json', 'whole.json', 'repeat.json'].map((f) => path.join(dir, f));
    fs.writeFileSync(bareFile, JSON.stringify(bare));
    fs.writeFileSync(wholeFile, whole);
    fs.writeFileSync(repeatFile, JSON.stringify(repeat));

    const write = await call(['ids', dir, '--write']);
    assert.equal(write.status, 0, write.stderr);
    assert.equal(write.stdout, `${bareFile}: 2 ids added\n`);
    assert.match(write.stderr, /\/blocks\/1: id paragraph-1\n/);
    const text = fs.readFileSync(bareFile, 'utf8');
    assert.ok(text.includes('\\u2028'), 'a line separator stays a \\u escape, as format writes it');
    assert.deepEqual(JSON.parse(text).blocks.map((b) => b.id), ['harbour-notes', 'paragraph-1']);
    assert.equal(fs.readFileSync(wholeFile, 'utf8'), whole);

    const check = await call(['ids', '--check', dir]);
    assert.equal(check.status, 0, check.stdout);

    assert.equal((await call(['ids', '--check', '--dedupe', dir])).status, 1);
    const dedupe = await call(['ids', dir, '--dedupe', '--write']);
    assert.equal(dedupe.status, 0, dedupe.stderr);
    assert.equal(dedupe.stdout, `${repeatFile}: 1 id renamed\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(repeatFile, 'utf8')).blocks.map((b) => b.id), ['a', 'a-2']);
    assert.equal((await call(['ids', '--check', '--dedupe', dir])).status, 0);
    assert.equal(fs.readFileSync(wholeFile, 'utf8'), whole);
  }));

test('ids --write leaves a doc a rewrite would change as it is and exits 2', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'lossy.json');
    const text = '{"blocks":[{"type":"paragraph","text":"One.","text":"Two."}]}';
    fs.writeFileSync(file, text);
    const r = await call(['ids', file, '--write']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /left as it is/);
    assert.equal(r.stdout, '');
    assert.equal(fs.readFileSync(file, 'utf8'), text);
  }));

test('ids --write refuses -o, stdin, --check and --rename', async () => {
  for (const [args, words] of [
    [['ids', 'a.json', '--write', '-o', 'x'], 'takes no --check, -o or --rename'],
    [['ids', '--write'], 'needs files, not stdin'],
    [['ids', '-', '--write'], 'needs files, not stdin'],
    [['ids', 'a.json', '--write', '--check'], 'takes no --check, -o or --rename'],
    [['ids', 'a.json', '--write', '--rename', 'a', 'b'], 'takes no --check, -o or --rename'],
  ]) {
    const r = await call(args, '[]');
    assert.equal(r.status, 2, args.join(' '));
    assert.ok(r.stderr.includes(words), r.stderr);
  }
});
