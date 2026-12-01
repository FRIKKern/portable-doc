import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

function note(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-import-ids-'));
  const file = path.join(dir, 'note.md');
  fs.writeFileSync(file, text);
  return { dir, file };
}

test('import --ids gives every block an id, a heading its slug, and names each on stderr', async (t) => {
  const { dir, file } = note('# Setup\n\nHello\n');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = await call(['import', file, '--ids']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks.map((b) => b.id), ['setup', 'paragraph-1']);
  assert.equal(r.stderr, `${file}: /blocks/0: id setup\n${file}: /blocks/1: id paragraph-1\n`);
  fs.writeFileSync(path.join(dir, 'doc.json'), r.stdout);
  assert.equal((await call(['ids', '--check', path.join(dir, 'doc.json')])).status, 0);
});

test('import without --ids leaves the blocks without ids', async (t) => {
  const { dir, file } = note('# Setup\n\nHello\n');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = await call(['import', file]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(JSON.parse(r.stdout).blocks.every((b) => b.id === undefined));
  assert.equal(r.stderr, '');
});

test('import --ids --json lists each added id as an id_added notice, and -o writes the doc with them', async (t) => {
  const { dir, file } = note('# Setup\n\nHello\n');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const json = JSON.parse((await call(['import', file, '--ids', '--json'])).stdout);
  assert.deepEqual(json.notices, [{ code: 'id_added', path: '/blocks/0', id: 'setup' }, { code: 'id_added', path: '/blocks/1', id: 'paragraph-1' }]);
  assert.deepEqual(json.doc.blocks.map((b) => b.id), ['setup', 'paragraph-1']);
  const out = path.join(dir, 'out.json');
  const r = await call(['import', file, '--ids', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')).blocks.map((b) => b.id), ['setup', 'paragraph-1']);
});

test('a folder import with --ids gives each doc its ids, a repeated heading -2', async (t) => {
  const { dir } = note('# Setup\n\n# Setup\n');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(os.tmpdir(), `${path.basename(dir)}-out`);
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const r = await call(['import', dir, '-o', out, '--ids']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'note.json'), 'utf8')).blocks.map((b) => b.id), ['setup', 'setup-2']);
  assert.match(r.stderr, /note\.md: \/blocks\/1: id setup-2\n$/);
});
