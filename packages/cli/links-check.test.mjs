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
    { type: 'image', src: './img/there.png', alt: 'There' },
    { type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/a', children: [{ type: 'text', value: 'web' }] }] },
    { type: 'paragraph', content: [{ type: 'link', href: 'mailto:crew@example.com', children: [{ type: 'text', value: 'mail' }] }] },
    { type: 'paragraph', content: [{ type: 'link', href: 'guide.json#part', children: [{ type: 'text', value: 'guide' }] }] },
    { type: 'image', src: './img/gone.png', alt: 'Gone' },
  ],
};

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'img'));
  fs.writeFileSync(path.join(dir, 'img', 'there.png'), '');
  fs.writeFileSync(path.join(dir, 'guide.json'), '{"blocks": []}');
  return dir;
}

test('links --check names only the missing file with its block path, skips https and mailto, exits 1', async (t) => {
  const dir = folder(t);
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const r = await call(['links', file, '--check']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, `${file}: missing ./img/gone.png at /blocks/4\nskipped 2 links not to a file (URL, mailto:, tel:, data:, #part or /root)\n`);
});

test('links --check exits 0 when every relative file is there', async (t) => {
  const dir = folder(t);
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: doc.blocks.slice(0, 4) }));
  const r = await call(['links', file, '--check']);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /missing/);
});

test('links --check of stdin with relative links is a usage error', async () => {
  const r = await call(['links', '--check'], JSON.stringify(doc));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--check needs the doc as a file/);
});
