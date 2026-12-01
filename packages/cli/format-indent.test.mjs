import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { laidWith } from './format-indent.js';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const doc = { title: 'Guide', blocks: [{ type: 'paragraph', id: 'p1', text: 'High  water\tat noon.' }] };

function tempFile(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-format-indent-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, text);
  return { dir, file };
}

test('format --indent 4 lays the doc out with four spaces a level, and it parses to the same value', async () => {
  const { dir, file } = tempFile(JSON.stringify(doc));
  try {
    const r = await call(['format', file, '--indent', '4']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${JSON.stringify(doc, null, 4)}\n`);
    assert.match(r.stdout.split('\n')[1], /^ {4}"title"/);
    assert.deepEqual(JSON.parse(r.stdout), doc);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('format --indent tab uses tabs, and --indent 2 is the default layout', async () => {
  const tab = await call(['format', '--indent=tab'], JSON.stringify(doc));
  assert.equal(tab.status, 0, tab.stderr);
  assert.equal(tab.stdout, `${JSON.stringify(doc, null, '\t')}\n`);
  const two = await call(['format', '--indent', '2'], JSON.stringify(doc));
  assert.equal(two.stdout, (await call(['format'], JSON.stringify(doc))).stdout);
  assert.equal(two.stdout, `${JSON.stringify(doc, null, 2)}\n`);
});

test('format --check --indent 4 passes a four-space file and fails a two-space one; --write --indent 4 fixes it', async () => {
  const { dir, file } = tempFile(`${JSON.stringify(doc, null, 4)}\n`);
  try {
    assert.equal((await call(['format', '--check', '--indent', '4', file])).status, 0);
    fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
    const r = await call(['format', '--check', '--indent', '4', file]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /not formatted/);
    assert.equal((await call(['format', '--write', '--indent', '4', file])).status, 0);
    assert.equal(fs.readFileSync(file, 'utf8'), `${JSON.stringify(doc, null, 4)}\n`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('format --indent 3 is a usage error naming 2, 4 and tab', async () => {
  const r = await call(['format', '--indent', '3'], JSON.stringify(doc));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--indent takes 2, 4 or tab/);
  assert.equal(r.stdout, '');
});

test('--lines with --indent keeps each block on one line and indents only the wrapper', () => {
  assert.equal(laidWith(doc, '    ', true), '{\n    "title": "Guide",\n    "blocks": [\n        {"type":"paragraph","id":"p1","text":"High  water\\tat noon."}\n    ]\n}\n');
  assert.deepEqual(JSON.parse(laidWith(doc, '\t', true)), doc);
});
