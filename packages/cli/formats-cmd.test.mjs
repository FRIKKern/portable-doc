// SPDX-License-Identifier: Apache-2.0
// portable-doc formats: every row of the read table (import-formats.js) and the write table
// (formats.js) once, merged by id, with its reads, writes, binary and browser flags from the rows.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatList } from './commands/formats.js';
import { FORMATS } from './formats.js';
import { INPUT_FORMATS } from './import-formats.js';
import { TEXT_FORMATS } from './text-formats.js';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(['formats', ...args], io);
  return r;
}

const readId = (row) => row.from ?? row.id;

test('formats --json lists every id of both tables once, with the flags the rows give', async () => {
  const r = await call(['--json']);
  assert.equal(r.status, 0, r.stderr);
  const list = JSON.parse(r.stdout);
  assert.deepEqual(list, formatList());
  const ids = list.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length, 'an id listed twice');
  const want = new Set([...INPUT_FORMATS.map(readId), ...FORMATS.map((w) => w.name)]);
  assert.deepEqual([...ids].sort(), [...want].sort());
  for (const f of list) {
    const reader = INPUT_FORMATS.find((row) => readId(row) === f.id);
    const writer = FORMATS.find((w) => w.name === f.id);
    assert.deepEqual(Object.keys(f), ['id', 'name', 'ends', 'reads', 'writes', 'binary', 'browser'], f.id);
    assert.equal(f.reads, Boolean(reader), `${f.id} reads`);
    assert.equal(f.writes, Boolean(writer), `${f.id} writes`);
    assert.equal(f.binary, writer?.binary === true, `${f.id} binary`);
    assert.equal(f.browser, reader?.browser === true || TEXT_FORMATS.some((w) => w.name === f.id), `${f.id} browser`);
    for (const end of reader?.ends ?? []) assert.ok(f.ends.includes(end), `${f.id} ends with .${end}`);
  }
});

test('markdown and rst are read and written, pptx is binary, a folder format is read only', () => {
  const by = Object.fromEntries(formatList().map((f) => [f.id, f]));
  for (const id of ['markdown', 'rst']) assert.deepEqual([by[id].reads, by[id].writes], [true, true], id);
  assert.equal(by.markdown.browser, true);
  assert.deepEqual(by.markdown.ends.slice(0, 2), ['md', 'markdown']);
  assert.equal(by.pptx.binary, true);
  assert.equal(by.ipynb.reads && by.ipynb.writes, true, 'a notebook round-trips under the name convert --from takes');
  assert.deepEqual([by.notion.reads, by.notion.writes, by.notion.ends], [true, false, []]);
  assert.deepEqual([by.chunks.reads, by.chunks.writes], [false, true]);
});

test('--reads lists only the read formats, --writes only the written, and both together is a usage error', async () => {
  const reads = JSON.parse((await call(['--reads', '--json'])).stdout);
  assert.deepEqual(reads.map((f) => f.id), formatList().filter((f) => f.reads).map((f) => f.id));
  assert.ok(reads.length && reads.every((f) => f.reads));
  const writes = JSON.parse((await call(['--writes', '--json'])).stdout);
  assert.ok(writes.length && writes.every((f) => f.writes));
  const both = await call(['--reads', '--writes']);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--reads and --writes/);
  assert.equal((await call(['notes.md'])).status, 2);
});

test('the text output has a line per format with its round-trip column, and a total', async () => {
  const r = await call([]);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.match(lines[0], /^id +name +endings +reads +writes +binary +playground +round-trips$/);
  const list = formatList();
  assert.match(lines.find((l) => l.startsWith('markdown ')), /\.md \.markdown +yes +yes +no +yes +yes$/);
  assert.match(lines.find((l) => l.startsWith('notion ')), /\(folder\) +yes +no +no +no +no$/);
  assert.equal(lines.at(-1), `${list.length} formats: ${list.filter((f) => f.reads).length} read, ${list.filter((f) => f.writes).length} written, ${list.filter((f) => f.reads && f.writes).length} both.`);
});
