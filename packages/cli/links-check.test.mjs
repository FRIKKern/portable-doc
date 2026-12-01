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
    { type: 'image', src: './img/harbour.png', alt: 'The harbour' },
    { type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/tides', children: [{ type: 'text', value: 'tides' }] }] },
    { type: 'paragraph', content: [{ type: 'link', href: 'mailto:harbour@example.com', children: [{ type: 'text', value: 'write' }] }] },
    { type: 'image', src: './img/pier.png', alt: 'The pier' },
    { type: 'paragraph', content: [{ type: 'link', href: '#top', children: [{ type: 'text', value: 'top' }] }] },
  ],
};

test('links --check names only the missing relative file with its block path and exits 1', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-check-'));
  fs.mkdirSync(path.join(dir, 'img'));
  fs.writeFileSync(path.join(dir, 'img', 'harbour.png'), '');
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  try {
    const r = await call(['links', '--check', file]);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stdout, `${file}: missing ./img/pier.png at /blocks/3\n2 relative links checked, 1 missing; 3 links skipped (absolute, mailto:, tel:, data:, #part)\n`);
    fs.writeFileSync(path.join(dir, 'img', 'pier.png'), '');
    const ok = await call(['links', '--check', file]);
    assert.equal(ok.status, 0, ok.stderr);
    assert.doesNotMatch(ok.stdout, /missing \./);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test('links --check on stdin skips https and mailto, and a relative link there is a usage error', async () => {
  const remote = { blocks: doc.blocks.filter((b) => b.type === 'paragraph') };
  const r = await call(['links', '--check'], JSON.stringify(remote));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '0 relative links checked, 0 missing; 3 links skipped (absolute, mailto:, tel:, data:, #part)\n');
  const rel = await call(['links', '--check'], JSON.stringify(doc));
  assert.equal(rel.status, 2);
  assert.equal(rel.stdout, '');
});
