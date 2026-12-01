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

const text = (value) => [{ type: 'text', value }];
const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
const image = (alt) => ({ type: 'image', src: '/img/harbour.jpg', alt });

function file(blocks) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-long-'));
  const at = path.join(dir, 'notes.json');
  fs.writeFileSync(at, JSON.stringify({ blocks }));
  return at;
}

test('a 200-word paragraph gives one long-paragraph line with its count; --max-words 250 gives none', async () => {
  const at = file([{ type: 'paragraph', content: text(long) }, { type: 'paragraph', content: text('A short one.') }]);
  const r = await call(['lint', at]);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.split('\n').filter(Boolean);
  assert.equal(lines.length, 1, r.stdout);
  assert.match(lines[0], /: long-paragraph at \/blocks\/0: .*\b200\b.*split/);

  const roomy = await call(['lint', '--max-words', '250', at]);
  assert.equal(roomy.status, 0, roomy.stdout + roomy.stderr);
  assert.equal(roomy.stdout, '');
});

test('alt text that is a file name or path gives alt-filename; words give none', async () => {
  const at = file([image('IMG_1234.jpg'), image('./img/hero.png'), image('A harbour at dawn')]);
  const r = await call(['lint', '--json', at]);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((p) => [p.rule, p.path]), [['alt-filename', '/blocks/0'], ['alt-filename', '/blocks/1']]);
  assert.match(JSON.parse(r.stdout)[0].message, /say what the image shows/);
});

test('--ignore long-paragraph,alt-filename exits 0; --max-words under 20 or not a whole number is a usage error', async () => {
  const at = file([{ type: 'paragraph', content: text(long) }, image('IMG_1234.jpg')]);
  const quiet = await call(['lint', '--ignore', 'long-paragraph,alt-filename', at]);
  assert.equal(quiet.status, 0, quiet.stdout + quiet.stderr);
  assert.equal(quiet.stdout, '');

  for (const bad of ['5', '19', '2.5', 'many']) {
    const r = await call(['lint', '--max-words', bad, at]);
    assert.equal(r.status, 2, `--max-words ${bad}`);
    assert.match(r.stderr, /--max-words takes a whole number from 20/);
  }

  const nope = await call(['lint', '--ignore', 'nope', at]);
  assert.equal(nope.status, 2);
  assert.match(nope.stderr, /long-paragraph, alt-filename/);
});

test('--fix leaves a long paragraph and a file-name alt as they are', async () => {
  const blocks = [{ type: 'paragraph', content: text(long) }, image('IMG_1234.jpg')];
  const at = file(blocks);
  const r = await call(['lint', '--fix', at]);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).blocks, blocks);
  assert.match(r.stderr, /long-paragraph/);
  assert.match(r.stderr, /alt-filename/);
});
