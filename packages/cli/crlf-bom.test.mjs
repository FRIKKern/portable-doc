// SPDX-License-Identifier: Apache-2.0
// A doc saved on Windows, with CRLF line endings, a UTF-8 byte order mark or both, reads the same as a
// plain one in every command: the same problems at the same line and column, a baseline written from the
// LF copy matching the others, the same render. format keeps a CRLF file's line endings and its byte order
// mark, as its README says, so it never flips a whole file. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

const para = (id, text, extra = {}) => ({ type: 'paragraph', id, text, ...extra });
const link = (href, text) => ({ type: 'paragraph', id: `to-${text}`, children: [{ type: 'link', href, children: [{ type: 'text', text }] }] });
// Three shared docs, laid out as format lays them: lint problems and links (a dead anchor in another doc
// among them), a doc the schema refuses, and one whose JSON breaks on its fourth line.
const DOCS = {
  'notes.json': `${JSON.stringify({ title: 'Harbour notes', blocks: [{ type: 'heading', id: 'tides', level: 2, text: 'Tides' }, para('moor', 'Moor the the boat.'), link('./crew.json#watch', 'watch'), link('./crew.json#galley', 'galley'), link('./gone.json', 'gone')] }, null, 2)}\n`,
  'crew.json': `${JSON.stringify({ title: 'Crew', blocks: [{ type: 'heading', id: 'watch', level: 2, text: 'Watch' }, para('one', 'Coil the rope.'), para('one', 'Check the the tide.')] }, null, 2)}\n`,
  'broken.json': '{\n  "title": "Broken",\n  "blocks": [\n    { "type": "paragraph", "id": "a", "text": nope }\n  ]\n}\n',
};
const WAYS = { lf: (t) => t, crlf: (t) => t.replace(/\n/g, '\r\n'), bom: (t) => `\uFEFF${t}`, 'crlf-bom': (t) => `\uFEFF${t.replace(/\n/g, '\r\n')}` };

/** A temp git root with one folder per way, docs/<way>/, each holding the three docs written that way. */
function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'crlf-bom-')));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [way, write] of Object.entries(WAYS)) {
    fs.mkdirSync(path.join(dir, way));
    for (const [name, text] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, way, name), write(text));
  }
  return dir;
}

/** Runs the CLI from `dir`; { status, stdout, stderr }. */
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

// Each command, run from inside one way's folder on the file names, so its output names no way.
const RUNS = [
  ['validate', 'notes.json', 'crew.json', 'broken.json'],
  ['validate', '--format', 'compact', 'notes.json', 'crew.json', 'broken.json'],
  ['lint', 'notes.json', 'crew.json'],
  ['lint', '--format', 'compact', 'notes.json', 'crew.json', 'broken.json'],
  ['check', '--json', '--no-config', '.'],
  ['check', '--format', 'compact', '--no-config', '.'],
  ['format', '--check', 'notes.json', 'crew.json', 'broken.json'],
  ['links', 'notes.json'],
  ['links', '--check', 'notes.json'],
  ['stats', 'notes.json', 'crew.json'],
  ['words', 'notes.json'],
  ['outline', 'notes.json'],
  ['render', '--format', 'markdown', 'notes.json'],
];
// Commands whose CRLF or BOM copy may differ from the LF one, each with its reason. None today.
const EXCUSED = {};

test('every command gives the same result for the LF, CRLF, BOM and CRLF+BOM copies', async () => {
  const dir = repo();
  for (const args of RUNS) {
    const key = args.join(' ');
    const lf = await call(path.join(dir, 'lf'), args);
    assert.ok(lf.stdout || lf.stderr, `${key} says something`);
    for (const way of Object.keys(WAYS).filter((w) => w !== 'lf')) {
      if (EXCUSED[`${way}: ${key}`]) continue;
      assert.deepEqual(await call(path.join(dir, way), args), lf, `${key} on the ${way} copy`);
    }
  }
});

test('problem lines and columns are the same in all four copies, and the bad JSON is placed on its fourth line', async () => {
  const dir = repo();
  const lf = await call(path.join(dir, 'lf'), ['check', '--format', 'compact', '--no-config', '.']);
  assert.match(lf.stdout, /^broken\.json:4:\d+: error read\/json/m);
  assert.match(lf.stdout, /^crew\.json:\d+:\d+: \w+ lint\//m);
  for (const way of Object.keys(WAYS)) assert.equal((await call(path.join(dir, way), ['check', '--format', 'compact', '--no-config', '.'])).stdout, lf.stdout, way);
});

test('a baseline written from the LF copy matches every other copy', async () => {
  const dir = repo();
  const base = path.join(dir, 'baseline.json');
  const docs = ['notes.json', 'crew.json'];
  const wrote = await call(path.join(dir, 'lf'), ['check', '--no-config', ...docs, '--write-baseline', base]);
  assert.equal(wrote.status, 0, wrote.stderr);
  assert.ok(JSON.parse(fs.readFileSync(base, 'utf8')).length >= 3, 'the baseline holds the problems');
  for (const way of Object.keys(WAYS)) {
    const r = await call(path.join(dir, way), ['check', '--no-config', ...docs, '--baseline', base]);
    assert.equal(r.status, 0, `${way}: ${r.stdout}${r.stderr}`);
  }
});

test('format --write keeps a CRLF file CRLF and a byte order mark; a second run changes nothing', async () => {
  const dir = repo();
  const squeezed = (t) => JSON.stringify(JSON.parse(t));
  for (const [way, write] of Object.entries(WAYS)) {
    const file = path.join(dir, way, 'notes.json');
    fs.writeFileSync(file, write(`${squeezed(DOCS['notes.json'])}\n`));
    const r = await call(path.join(dir, way), ['format', '--write', 'notes.json']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(fs.readFileSync(file, 'utf8'), write(DOCS['notes.json']), `${way}: line endings and byte order mark kept`);
    assert.deepEqual(await call(path.join(dir, way), ['format', '--check', 'notes.json']), { stdout: '', stderr: '', status: 0 }, `${way} is formatted after one run`);
  }
  // Printed to stdout the doc keeps its line endings too.
  assert.equal((await call(path.join(dir, 'crlf'), ['format', 'crew.json'])).stdout, WAYS.crlf(DOCS['crew.json']));
});

test('each excused command has a reason', () => {
  for (const [key, why] of Object.entries(EXCUSED)) assert.ok(typeof why === 'string' && why.length > 10, key);
});
