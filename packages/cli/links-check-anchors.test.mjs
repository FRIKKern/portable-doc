// links --check finds dead in-doc jumps: a #name that is no heading anchor or block id,
// in the doc itself or in the .json doc a relative link names.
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

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const words = (value, id) => ({ type: 'paragraph', ...(id ? { id } : {}), content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });

/** A temp folder holding `docs`, a map from file name to its blocks. */
function folder(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-check-anchors-'));
  for (const [name, blocks] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify({ blocks }));
  return dir;
}

test('links --check prints the #name with no heading of that name and exits 1', async () => {
  const dir = folder({ 'doc.json': [heading('Install'), linked('#install'), linked('#setup')] });
  const file = path.join(dir, 'doc.json');
  const r = await call(['links', '--check', file]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, `${file}: missing #setup at /blocks/2\n2 relative or #name links checked, 1 missing; 0 other links skipped (URLs, /paths, mailto:, tel:, data:)\n`);
  fs.rmSync(dir, { recursive: true });
});

test('links --check passes a #name that is a block id', async () => {
  const dir = folder({ 'doc.json': [words('Fuel is at the north pier.', 'fuel-dock'), linked('#fuel-dock')] });
  const r = await call(['links', '--check', path.join(dir, 'doc.json')]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, '1 relative or #name link checked, 0 missing; 0 other links skipped (URLs, /paths, mailto:, tel:, data:)\n');
  fs.rmSync(dir, { recursive: true });
});

test('links --check looks up ./b.json#usage in b.json: missing without a Usage heading, there with one', async () => {
  const dir = folder({ 'a.json': [linked('./b.json#usage')], 'b.json': [heading('Install')] });
  const a = path.join(dir, 'a.json');
  const r = await call(['links', '--check', a]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout.split('\n')[0], `${a}: missing ./b.json#usage at /blocks/0`);
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify({ blocks: [heading('Install'), heading('Usage')] }));
  const ok = await call(['links', '--check', a]);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  fs.rmSync(dir, { recursive: true });
});

test('links --check checks #name links of a doc on stdin; a relative link there is still refused', async () => {
  const r = await call(['links', '--check'], JSON.stringify([heading('Install'), linked('#install'), linked('#gone')]));
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /missing #gone at \/blocks\/2\n/);
  const near = await call(['links', '--check'], JSON.stringify([linked('#install'), linked('./b.json')]));
  assert.equal(near.status, 2);
  assert.match(near.stderr, /stdin/);
});
