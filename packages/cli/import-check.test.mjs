// SPDX-License-Identifier: Apache-2.0
// import <folder> -o <folder> --check writes nothing, names each note whose doc is missing or differs
// (exit 1), and exits 0 when every doc is what import would write; --json gives each file's state.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-check-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
/** Every file under `dir` with its bytes, to see that --check wrote nothing. */
const snapshot = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).sort().map((f) => [f, fs.statSync(path.join(dir, f)).isFile() ? fs.readFileSync(path.join(dir, f), 'utf8') : 'dir']));

const notes = path.join(tmp, 'notes');
const docs = path.join(tmp, 'docs');
const a = path.join(notes, 'a.md');
const b = path.join(notes, 'sub', 'b.md');
const c = path.join(notes, 'c.md');
put(a, '# Alpha\n\nOne.\n');
put(b, '# Beta\n\nTwo.\n');
put(c, '# Gamma\n\nThree.\n');

test('import --check names the missing and the differing doc, writes nothing, and exits 0 once all match', async () => {
  assert.equal((await call(['import', notes, '-o', docs])).status, 0);
  assert.equal((await call(['import', notes, '-o', docs, '--check'])).status, 0);
  put(a, '# Alpha\n\nOne, edited.\n');
  fs.rmSync(path.join(docs, 'sub', 'b.json'));
  const before = snapshot(docs);
  const r = await call(['import', notes, '-o', docs, '--check']);
  assert.equal(r.status, 1, r.stderr);
  const aDoc = path.join(docs, 'a.json');
  const bDoc = path.join(docs, 'sub', 'b.json');
  assert.match(r.stdout, new RegExp(`^${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: ${aDoc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} differs\n  line \\d+: has .*One\\..*, want .*One, edited\\..*\n`, 'm'));
  assert.ok(r.stdout.includes(`${b}: ${bDoc} missing\n`), r.stdout);
  assert.ok(!r.stdout.includes(c), r.stdout);
  assert.deepEqual(snapshot(docs), before);

  const json = JSON.parse((await call(['import', notes, '-o', docs, '--check', '--json'])).stdout);
  assert.equal(json.ok, false);
  assert.deepEqual(json.files.map((f) => [f.file, f.output, f.state]), [[a, aDoc, 'differs'], [c, path.join(docs, 'c.json'), 'same'], [b, bDoc, 'missing']]);
  assert.deepEqual(snapshot(docs), before);

  assert.equal((await call(['import', notes, '-o', docs])).status, 0);
  const fresh = await call(['import', notes, '-o', docs, '--check']);
  assert.equal(fresh.status, 0, fresh.stdout);
  assert.equal(fresh.stdout, '');
});

test('import --check --ids compares the docs --ids would write', async () => {
  assert.equal((await call(['import', notes, '-o', docs])).status, 0);
  const r = await call(['import', notes, '-o', docs, '--check', '--ids', '--json']);
  assert.equal(r.status, 1);
  assert.ok(JSON.parse(r.stdout).files.every((f) => f.state === 'differs'));
  assert.equal((await call(['import', notes, '-o', docs, '--ids'])).status, 0);
  assert.equal((await call(['import', notes, '-o', docs, '--check', '--ids'])).status, 0);
  assert.equal((await call(['import', notes, '-o', docs, '--check'])).status, 1);
});

test('import --check on one file is a usage error', async () => {
  const r = await call(['import', a, '--check']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--check compares a folder of notes/);
});
