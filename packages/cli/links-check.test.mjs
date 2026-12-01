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

const doc = {
  blocks: [
    { type: 'image', src: './img/here.png', alt: 'Here' },
    { type: 'paragraph', content: [{ type: 'text', value: 'Write', marks: [{ type: 'link', href: 'mailto:desk@example.com' }] }] },
    { type: 'image', src: './img/gone.png', alt: 'Gone' },
    { type: 'paragraph', content: [{ type: 'text', value: 'Tides', marks: [{ type: 'link', href: 'https://example.com/tides' }] }] },
  ],
};
const skipped = '2 links skipped (absolute, mailto:, tel:, data:, #fragment)';

test('links --check prints only the missing relative link with its block path and exits 1', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-check-'));
  fs.mkdirSync(path.join(dir, 'img'));
  fs.writeFileSync(path.join(dir, 'img', 'here.png'), '');
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  try {
    const r = await call(['links', file, '--check']);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stdout, `${file}: missing ./img/gone.png at /blocks/2\n2 relative links checked, 1 missing; ${skipped}\n`);
    fs.writeFileSync(path.join(dir, 'img', 'gone.png'), '');
    const found = await call(['links', file, '--check']);
    assert.equal(found.status, 0, found.stderr);
    assert.equal(found.stdout, `2 relative links checked, 0 missing; ${skipped}\n`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('links --check skips https and mailto links; relative links on stdin are a usage error', async () => {
  const absolute = await call(['links', '--check'], JSON.stringify({ blocks: [doc.blocks[1], doc.blocks[3]] }));
  assert.equal(absolute.status, 0, absolute.stderr);
  assert.equal(absolute.stdout, `0 relative links checked, 0 missing; ${skipped}\n`);
  const stdin = await call(['links', '--check'], JSON.stringify(doc));
  assert.equal(stdin.status, 2);
  assert.match(stdin.stderr, /no folder/);
});
