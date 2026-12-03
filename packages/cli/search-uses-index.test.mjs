// search --index answers from the file index wrote while the docs are as stamped there, reading none of
// them, with the results a fresh build gives; an edited doc makes it read them all, and --update-index
// rewrites the file. Reads are counted by a spy on fs.readFileSync, which every doc read goes through.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'search-uses-index-'));
const home = process.cwd();
after(() => {
  process.chdir(home);
  fs.rmSync(dir, { recursive: true, force: true });
});
const docs = path.join(dir, 'docs');
const out = path.join(dir, 'search.json');

// 200 synthetic docs, each a few sections with words picked by its number, so scores spread and some tie.
const WORDS = ['harbour', 'tide', 'ferry', 'anchor', 'install', 'windows', 'café', 'lighthouse', 'rope', 'dock', 'storm', 'chart'];
const word = (n) => WORDS[n % WORDS.length];
fs.mkdirSync(path.join(docs, 'more'), { recursive: true });
for (let i = 0; i < 200; i++) {
  const blocks = [
    { type: 'paragraph', text: `Notes ${i} on the ${word(i)}.` },
    { type: 'heading', level: 2, text: `The ${word(i * 7)} and the ${word(i + 3)}` },
    { type: 'paragraph', text: `Take the ${word(i * 3)} past the ${word(i * 5)}, then the ${word(i + 1)} again.` },
    { type: 'heading', level: 3, text: `${word(i * 11)} ${i}` },
    { type: 'paragraph', text: `${word(i * 2)} ${word(i * 2)} ${word(i * 13)} at noon.` },
  ];
  fs.writeFileSync(path.join(docs, i % 4 ? '' : 'more', `doc-${String(i).padStart(3, '0')}.json`), JSON.stringify({ blocks }));
}

let reads = [];
const read = fs.readFileSync;
fs.readFileSync = function (file, ...rest) {
  if (typeof file === 'string' && file.includes(`${path.sep}docs${path.sep}`)) reads.push(file);
  return read.call(this, file, ...rest);
};

const QUERIES = ['harbour tide', 'cafe windows', 'install ferry chart', 'rope', 'lighthouse 42'];

/** search for `query` on the folder, with `more` flags: { stdout, status, reads }, reads the doc files it read. */
async function search(query, ...more) {
  reads = [];
  const r = await call(['search', query, docs, '--limit', '25', ...more]);
  assert.notEqual(r.status, 2, r.stderr);
  return { ...r, reads: reads.length };
}

test('with a current index, search reads no doc and answers as a fresh build does, in JSON and as lines', async () => {
  const wrote = await call(['index', docs, '-o', out]);
  assert.equal(wrote.status, 0, wrote.stderr);
  assert.match(wrote.stderr, /200 docs/);
  for (const query of QUERIES) {
    for (const json of [['--json'], []]) {
      const fresh = await search(query, ...json);
      assert.equal(fresh.reads, 200, 'without --index every doc is read');
      const indexed = await search(query, ...json, '--index', out);
      assert.equal(indexed.reads, 0, `"${query}" read no doc`);
      assert.equal(indexed.stdout, fresh.stdout, `"${query}" ${json.join('')}`);
      assert.equal(indexed.status, fresh.status);
    }
  }
  assert.ok(JSON.parse((await search('harbour tide', '--json', '--index', out)).stdout).length > 10);
});

test('a doc touched but not changed is hashed, alone, and the index still answers', async () => {
  const doc = path.join(docs, 'doc-001.json');
  const later = new Date('2030-01-01T00:00:00Z');
  fs.utimesSync(doc, later, later);
  const indexed = await search('ferry', '--json', '--index', out);
  assert.equal(indexed.reads, 1, 'only the touched doc is read, for its hash');
  assert.equal(indexed.stdout, (await search('ferry', '--json')).stdout);
});

test('an edited doc makes search read every doc; --update-index rewrites the file, and then it answers again', async () => {
  const doc = path.join(docs, 'doc-002.json');
  fs.writeFileSync(doc, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Seagull' }, { type: 'paragraph', text: 'A seagull on the harbour wall.' }] }));
  const before = fs.readFileSync(out, 'utf8');
  const stale = await search('seagull harbour', '--json', '--index', out);
  assert.ok(stale.reads >= 200, 'every doc is read (and the changed ones hashed first)');
  assert.equal(stale.stdout, (await search('seagull harbour', '--json')).stdout);
  assert.equal(JSON.parse(stale.stdout)[0].heading, 'Seagull', 'the edit is searched, not the stale index');
  assert.equal(fs.readFileSync(out, 'utf8'), before, 'without --update-index the file is left as it was');

  reads = [];
  const updated = await call(['search', 'seagull', docs, '--index', out, '--update-index']);
  assert.equal(updated.status, 0, updated.stderr);
  assert.match(updated.stderr, /search\.json: stale, rewritten\n$/);
  assert.notEqual(fs.readFileSync(out, 'utf8'), before);
  for (const query of [...QUERIES, 'seagull harbour']) {
    const indexed = await search(query, '--json', '--index', out);
    assert.equal(indexed.reads, 0, `"${query}" read no doc after the rewrite`);
    assert.equal(indexed.stdout, (await search(query, '--json')).stdout, query);
  }
  // A new doc is stale too.
  fs.writeFileSync(path.join(docs, 'new.json'), JSON.stringify({ blocks: [{ type: 'paragraph', text: 'A new harbour.' }] }));
  assert.equal((await search('harbour', '--index', out)).reads, 201);
  fs.rmSync(path.join(docs, 'new.json'));
});

test('the index key of portable-doc.json gives the file; --update-index without one is a usage error', async () => {
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ index: 'search.json' }));
  process.chdir(dir);
  try {
    const indexed = await search('storm anchor', '--json');
    assert.equal(indexed.reads, 0);
    assert.equal(indexed.stdout, (await search('storm anchor', '--json', '--index', path.join(dir, 'missing.json'))).stdout);
  } finally {
    process.chdir(home);
  }
  const bad = await call(['search', 'storm', docs, '--update-index']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--update-index rewrites the --index file/);
});
