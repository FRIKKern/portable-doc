// SPDX-License-Identifier: Apache-2.0
// search --index answers from the file portable-doc index wrote, reading no doc while it is current,
// with the rows the docs give; a changed doc makes it read the docs, and --update-index rewrites the file.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, mock, test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'search-uses-index-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const docs = path.join(dir, 'docs');
const out = path.join(dir, 'search.json');
const TOPICS = ['install', 'windows', 'paths', 'upgrade', 'harbour', 'café', 'backup', 'restore', 'linux', 'tokens'];
const docOf = (i) => ({
  blocks: [
    { type: 'paragraph', text: `Doc ${i} is about ${TOPICS[i % 10]} and ${TOPICS[(i * 3) % 10]}.` },
    { type: 'heading', level: 2, text: `${TOPICS[(i * 7) % 10]} guide ${i}` },
    { type: 'paragraph', text: `Run the ${TOPICS[i % 10]} step ${(i % 4) + 1} times, then check ${TOPICS[(i + 1) % 10]}.` },
    { type: 'heading', level: 2, text: 'Notes' },
    { type: 'paragraph', text: `${TOPICS[(i + 5) % 10]} works on ${i % 2 ? 'Windows' : 'Linux'}.` },
  ],
});
for (let i = 0; i < 200; i++) {
  const file = path.join(docs, `part-${i % 4}`, `doc-${String(i).padStart(3, '0')}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(docOf(i)));
}
const QUERIES = ['install windows', 'cafe', 'paths backup linux', 'notes', 'harbour guide'];

/** `search --json` for each query, with `more` flags, and how many times a doc was read through fs.readFileSync. */
async function searchAll(more = []) {
  const spy = mock.method(fs, 'readFileSync');
  try {
    const rows = [];
    for (const query of QUERIES) {
      const r = await call(['search', query, docs, '--json', '--limit', '25', ...more]);
      assert.equal(r.status, 0, r.stderr);
      rows.push(JSON.parse(r.stdout));
    }
    const reads = spy.mock.calls.filter((c) => String(c.arguments[0]).startsWith(`${docs}${path.sep}`)).length;
    return { rows, reads };
  } finally {
    spy.mock.restore();
  }
}

test('with a current index of 200 docs, search reads no doc and gives the rows a fresh build gives', async () => {
  const wrote = await call(['index', docs, '-o', out]);
  assert.equal(wrote.status, 0, wrote.stderr);
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).sources.length, 200);
  const fresh = await searchAll();
  assert.ok(fresh.reads >= 200, 'without --index every doc is read');
  assert.ok(fresh.rows.every((rows) => rows.length > 0));
  const indexed = await searchAll(['--index', out]);
  assert.equal(indexed.reads, 0, 'a current index reads no doc');
  assert.deepEqual(indexed.rows, fresh.rows);
  // The plain lines are the same too.
  assert.equal((await call(['search', 'install windows', docs, '--index', out])).stdout, (await call(['search', 'install windows', docs])).stdout);
});

test('a doc touched but unchanged is hashed, and stays current', async () => {
  const file = path.join(docs, 'part-1', 'doc-005.json');
  const later = new Date(Date.now() + 60_000);
  fs.utimesSync(file, later, later);
  const indexed = await searchAll(['--index', out]);
  assert.equal(indexed.reads, QUERIES.length, 'only the touched doc is read, once a search, for its hash');
  assert.deepEqual(indexed.rows, (await searchAll()).rows);
});

test('editing one doc makes search read the docs, and --update-index rewrites the file', async () => {
  const file = path.join(docs, 'part-2', 'doc-010.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Zebra crossing' }, { type: 'paragraph', text: 'Install the zebra filter on Windows.' }] }));
  const fresh = await searchAll();
  const stale = await searchAll(['--index', out]);
  assert.ok(stale.reads >= 200, 'a stale index is not used');
  assert.deepEqual(stale.rows, fresh.rows);
  const note = await call(['search', 'zebra', docs, '--index', out]);
  assert.equal(note.status, 0);
  assert.match(note.stderr, /search\.json: not current, so the docs were read; --update-index writes it anew\n$/);
  const before = fs.readFileSync(out, 'utf8');
  const updated = await call(['search', 'zebra', docs, '--index', out, '--update-index']);
  assert.equal(updated.status, 0, updated.stderr);
  assert.match(updated.stderr, /search\.json: 200 docs, \d+ sections\n$/);
  assert.notEqual(fs.readFileSync(out, 'utf8'), before);
  const again = await searchAll(['--index', out]);
  assert.equal(again.reads, 0, 'the rewritten index is current');
  assert.deepEqual(again.rows, fresh.rows);
  assert.equal(JSON.parse((await call(['search', 'zebra', docs, '--index', out, '--json'])).stdout)[0].heading, 'Zebra crossing');
});

test('portable-doc.json\'s index names the file; a missing one is said, and --update-index alone is a usage error', async () => {
  const home = process.cwd();
  process.chdir(dir);
  try {
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ index: 'search.json' }));
    const spy = mock.method(fs, 'readFileSync');
    const r = await call(['search', 'install windows', 'docs', '--json']);
    const reads = spy.mock.calls.filter((c) => String(c.arguments[0]).includes(`docs${path.sep}`)).length;
    spy.mock.restore();
    assert.equal(r.status, 0, r.stderr);
    // The index was written for the folder by its absolute path, so docs/… names differ: it is not current here.
    assert.match(r.stderr, /not current/);
    assert.ok(reads >= 200);
    assert.equal((await call(['search', 'install', 'docs', '--update-index'])).status, 0);
    const spy2 = mock.method(fs, 'readFileSync');
    const r2 = await call(['search', 'install windows', 'docs', '--json']);
    const reads2 = spy2.mock.calls.filter((c) => String(c.arguments[0]).includes(`docs${path.sep}`)).length;
    spy2.mock.restore();
    assert.equal(r2.stdout, r.stdout);
    assert.equal(reads2, 0);
    fs.rmSync(path.join(dir, 'portable-doc.json'));
    const missing = await call(['search', 'install', 'docs', '--index', 'nowhere.json']);
    assert.equal(missing.status, 0);
    assert.match(missing.stderr, /nowhere\.json: missing or not an index file, so the docs were read/);
    const lone = await call(['search', 'install', 'docs', '--update-index']);
    assert.equal(lone.status, 2);
    assert.match(lone.stderr, /--update-index needs --index <file>, or an index in portable-doc\.json/);
  } finally {
    process.chdir(home);
  }
});
