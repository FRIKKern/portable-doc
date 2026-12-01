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

const image = (src) => ({ type: 'image', src, alt: 'A picture' });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });

function folder(blocks) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-check-'));
  fs.mkdirSync(path.join(dir, 'img'));
  fs.writeFileSync(path.join(dir, 'img', 'here.png'), '');
  fs.writeFileSync(path.join(dir, 'other.json'), '[]');
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, JSON.stringify({ blocks }));
  return { dir, file };
}

test('links --check prints only the missing relative link with its block path and exits 1', async () => {
  const { dir, file } = folder([image('./img/here.png'), linked('other.json#part'), image('./img/gone.png'), linked('https://example.com/x'), linked('mailto:a@example.com'), linked('#top')]);
  const r = await call(['links', '--check', file]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, `${file}: missing other.json#part at /blocks/1\n${file}: missing ./img/gone.png at /blocks/2\n${file}: missing #top at /blocks/5\n4 relative or #name links checked, 3 missing; 2 other links skipped (URLs, /paths, mailto:, tel:, data:)\n`);
  fs.rmSync(dir, { recursive: true });
});

test('links --check exits 0 when every relative link is there; URLs and mailto: are skipped', async () => {
  const { dir, file } = folder([image('img/here.png'), linked('https://example.com/gone.png'), linked('mailto:a@example.com')]);
  const r = await call(['links', '--check', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '1 relative or #name link checked, 0 missing; 2 other links skipped (URLs, /paths, mailto:, tel:, data:)\n');
  assert.ok(fs.existsSync(file));
  fs.rmSync(dir, { recursive: true });
});

test('links --check of stdin with a relative link is a usage error; with --json too', async () => {
  const r = await call(['links', '--check'], JSON.stringify([image('./a.png')]));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /stdin/);
  const both = await call(['links', '--check', '--json'], JSON.stringify([image('./a.png')]));
  assert.equal(both.status, 2);
});
