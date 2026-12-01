// SPDX-License-Identifier: Apache-2.0
// explain --markdown prints a folder's errors as one Markdown report to post on
// a pull request: a section per invalid doc, its errors numbered, then the count.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-explain-md-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (dir, name, doc) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
};

const mixed = path.join(tmp, 'mixed');
const fine = path.join(tmp, 'fine');
put(mixed, 'good.json', { blocks: [{ type: 'paragraph', text: 'One.' }] });
put(mixed, 'broken.json', {
  blocks: [
    { id: 'a*b|c', type: 'paragraph', text: 'One.' },
    { id: 'a*b|c', type: 'paragraph', text: 'Two.' },
    { type: 'nope' },
  ],
});
put(fine, 'good.json', { blocks: [{ type: 'paragraph', text: 'One.' }] });

test('explain --markdown gives one section for the broken doc, its errors numbered, then the count', async () => {
  const r = await call(['explain', '--markdown', mixed]);
  assert.equal(r.status, 1);
  assert.equal(r.stderr, '');
  const lines = r.stdout.trimEnd().split('\n');
  const headings = lines.filter((l) => l.startsWith('## '));
  assert.equal(headings.length, 1, 'the valid doc gets no section');
  assert.ok(headings[0].endsWith('broken.json'), headings[0]);
  const items = lines.filter((l) => /^\d+\. /.test(l));
  assert.equal(items.length, 2);
  assert.ok(items[0].startsWith('1. unknown_block_type at /blocks/2/type'), items[0]);
  assert.ok(items[1].startsWith('2. duplicate_block_id at /blocks/1/id'), items[1]);
  assert.equal(lines.at(-1), '1 valid doc, 1 invalid doc.');
});

test('explain --markdown escapes the doc text it quotes', async () => {
  const r = await call(['explain', '--markdown', mixed]);
  assert.ok(r.stdout.includes('"a\\*b\\|c"'), r.stdout);
  assert.ok(!r.stdout.includes('"a*b|c"'), r.stdout);
});

test('explain --markdown --max-errors 1 counts the rest', async () => {
  const r = await call(['explain', '--markdown', '--max-errors', '1', mixed]);
  assert.equal(r.status, 1);
  assert.ok(r.stdout.includes('\n1 more error, not listed.\n'), r.stdout);
});

test('explain --markdown prints "Every doc is valid." when nothing is wrong', async () => {
  const r = await call(['explain', '--markdown', fine]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, 'Every doc is valid.\n');
});

test('explain --markdown cannot go with --json or --github', async () => {
  for (const other of ['--json', '--github']) {
    const r = await call(['explain', '--markdown', other, mixed]);
    assert.equal(r.status, 2, other);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, new RegExp(`--markdown cannot be used with ${other}`));
  }
});

test('explain --markdown --summary ends the report with the doc counts and the errors per code', async () => {
  const r = await call(['explain', '--markdown', '--summary', mixed]);
  assert.equal(r.status, 1);
  assert.equal(r.stderr, '');
  const lines = r.stdout.trimEnd().split('\n');
  assert.deepEqual(lines.slice(-5), [
    '1 valid doc, 1 invalid doc.',
    '',
    '- 2 docs: 1 valid, 1 invalid, 0 unreadable',
    '- duplicate_block_id 1 in 1 doc',
    '- unknown_block_type 1 in 1 doc',
  ]);
});
