import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { firstDiff } from './format-diff.js';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const doc = { blocks: [{ type: 'paragraph', text: 'The tide turns at noon.' }], title: 'Harbour' };
const laid = `${JSON.stringify(doc, null, 2)}\n`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-format-line-'));
const write = (base, text) => {
  const file = path.join(dir, base);
  fs.writeFileSync(file, text);
  return file;
};

test('format --check names the first differing line, as the file has it and as format writes it', async () => {
  const lines = laid.split('\n');
  assert.equal(lines[3], '      "type": "paragraph",');
  lines[3] = '      "type":"paragraph",';
  const file = write('spaced.json', lines.join('\n'));
  const r = await call(['format', '--check', file]);
  assert.deepEqual([r.status, r.stderr], [1, '']);
  assert.equal(r.stdout, `${file}: not formatted\n  line 4: has       "type":"paragraph",, want       "type": "paragraph",\n`);
});

test('format --check names the last line of a file that lacks the final newline', async () => {
  const file = write('no-newline.json', laid.trimEnd());
  const r = await call(['format', '--check', file]);
  assert.equal(r.status, 1);
  const last = laid.trimEnd().split('\n').length;
  assert.equal(r.stdout, `${file}: not formatted\n  line ${last}: has } (no final newline), want }\n`);
});

test('format --check prints nothing and exits 0 for a laid-out file', async () => {
  const r = await call(['format', '--check', write('fine.json', laid)]);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
});

test('firstDiff cuts each line to 80 characters and is null for equal text', () => {
  const long = `{"title":"${'x'.repeat(100)}"}`;
  const d = firstDiff(`${long}\n`, '{\n');
  assert.deepEqual([d.line, d.have.length, d.have.endsWith('…'), d.want], [1, 80, true, '{']);
  assert.equal(firstDiff(laid, laid), null);
});

test('format --check escapes a bidi override or line separator in the line it shows', async () => {
  const file = write('bidi.json', '{"title":"left\u202eright\u2028end","blocks":[]}\n');
  const r = await call(['format', '--check', file]);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, `${file}: not formatted\n  line 1: has {"title":"left\\u202eright\\u2028end","blocks":[]}, want {\n`);
  assert.doesNotMatch(r.stdout, /[\u202e\u2028]/);
});

test('firstDiff cuts a long line on whole characters, never between the halves of an emoji', () => {
  const d = firstDiff(`${'x'.repeat(78)}😀 and more\n`, '{\n');
  assert.equal(d.have, `${'x'.repeat(78)}😀…`);
  assert.doesNotMatch(d.have, /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/);
});
