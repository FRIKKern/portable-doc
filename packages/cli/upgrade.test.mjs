import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { toMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const old = {
  blocks: [
    { type: 'heading', level: 2, text: 'Harbour notes' },
    { type: 'paragraph', content: [{ type: 'text', value: 'The tide turns at noon.' }] },
    { type: 'code', lang: 'sh', code: 'echo moor' },
  ],
};

test('upgrade moves a heading text and a code block code to content and value, and names both paths', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-upgrade-'));
  const from = path.join(dir, 'old.json');
  const to = path.join(dir, 'new.json');
  fs.writeFileSync(from, JSON.stringify(old));
  const r = await call(['upgrade', from, '-o', to]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  const doc = JSON.parse(fs.readFileSync(to, 'utf8'));
  assert.deepEqual(doc.blocks[0], { type: 'heading', level: 2, content: [{ type: 'text', value: 'Harbour notes' }] });
  assert.deepEqual(doc.blocks[2], { type: 'code', lang: 'sh', value: 'echo moor' });
  assert.equal(validate(doc).ok, true);
  assert.equal(toMarkdown(doc), toMarkdown(old));
  assert.match(r.stderr, /\/blocks\/0: text -> content\n/);
  assert.match(r.stderr, /\/blocks\/2: code -> value\n/);
  assert.doesNotMatch(r.stderr, /\/blocks\/1/);
});

test('upgrade lists a value that loses to the current name as dropped, --json reports it, and exits 0 unchanged', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-upgrade-'));
  const to = path.join(dir, 'new.json');
  const both = [{ type: 'code', code: 'old', value: 'new' }];
  const r = await call(['upgrade', '-o', to, '--json'], JSON.stringify(both));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(to, 'utf8')), [{ type: 'code', value: 'new' }]);
  const report = JSON.parse(r.stdout);
  assert.deepEqual(report.dropped, [{ path: '/0/code', name: 'code', field: 'value' }]);
  const same = await call(['upgrade'], JSON.stringify([{ type: 'code', value: 'x' }]));
  assert.equal(same.status, 0);
  assert.deepEqual(JSON.parse(same.stdout), [{ type: 'code', value: 'x' }]);
  assert.equal(same.stderr, '<stdin>: no old names\n');
});
