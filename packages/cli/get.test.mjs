import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

/** The doc `import` makes of a heading and a paragraph, the heading given id setup, then a callout with a paragraph in its body. */
async function doc() {
  const r = await call(['import'], '# Setup\n\nThe tide turns at noon.\n');
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(r.stdout);
  d.blocks[0].id = 'setup';
  d.blocks.push({ type: 'callout', id: 'note', slots: { body: [{ type: 'paragraph', id: 'inside', text: 'Bring fuel.' }] } });
  return d;
}

test('get by a nested block path prints that block as JSON', async () => {
  const d = await doc();
  const r = await call(['get', '-', '/blocks/2/slots/body/0'], JSON.stringify(d));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), d.blocks[2].slots.body[0]);
});

test('get by id prints the block as markdown with --format markdown, and as text with --format text', async () => {
  const d = JSON.stringify(await doc());
  const md = await call(['get', '-', 'setup', '--format', 'markdown'], d);
  assert.equal(md.status, 0, md.stderr);
  assert.equal(md.stdout, '# Setup\n');
  const text = await call(['get', '-', 'inside', '--format', 'text'], d);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^Bring fuel\.\n$/);
});

test('get with an unknown id or path exits 1 naming the nearest; usage errors exit 2', async () => {
  const d = JSON.stringify(await doc());
  const id = await call(['get', '-', 'setpu'], d);
  assert.equal(id.status, 1);
  assert.equal(id.stdout, '');
  assert.equal(id.stderr, '<stdin>: no block with id setpu\nDid you mean setup?\n');
  const at = await call(['get', '-', '/blocks/9'], d);
  assert.equal(at.status, 1);
  assert.match(at.stderr, /^<stdin>: no block at \/blocks\/9\nDid you mean \/blocks\/[0-2]\?\n$/);
  assert.equal((await call(['get', '-'], d)).status, 2);
  assert.equal((await call(['get', '-', 'setup', '--format', 'html'], d)).status, 2);
});
