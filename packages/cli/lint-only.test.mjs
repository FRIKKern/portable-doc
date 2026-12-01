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

const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const empty = { type: 'paragraph', content: [] };
const image = { type: 'image', src: '/img/harbour.jpg' };

function docFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-only-'));
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [heading(2, 'Tides'), heading(4, 'Spring tides'), image, empty] }));
  return { dir, file };
}

test('lint --only image-alt lists just that rule and exits by it', async () => {
  const { file } = docFile();
  const r = await call(['lint', file, '--only', 'image-alt']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, `${file}: image-alt at /blocks/2: the image has no alt text; say what it shows in alt\n`);

  const clean = await call(['lint', file, '--only', 'bare-url,link-words']);
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.stdout, '');
});

test('lint --only empty-paragraph --fix removes the paragraph and keeps the heading jump', async () => {
  const { dir, file } = docFile();
  const out = path.join(dir, 'out.json');
  const r = await call(['lint', file, '--only', 'empty-paragraph', '--fix', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, `${file}: fixed empty-paragraph at /blocks/3: removed\n`);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')).blocks, [heading(2, 'Tides'), heading(4, 'Spring tides'), image]);
});

test('lint --only with an unknown rule, or with --ignore, is a usage error', async () => {
  const { file } = docFile();
  const unknown = await call(['lint', file, '--only', 'nope']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown rule .*nope.* in --only; the rules: heading-jump, image-alt/);

  const both = await call(['lint', file, '--only', 'image-alt', '--ignore', 'bare-url']);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--only or --ignore, not both/);
});
