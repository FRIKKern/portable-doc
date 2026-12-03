// SPDX-License-Identifier: Apache-2.0
// import and convert --dry-run list each file they would write, with its formats and notice counts, and write nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-dry-test-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const at = (rel) => path.join(tmp, rel);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Every file under the test folder with its bytes, and the dry runs' own temporary folders: what a dry run must leave as it found.
const scratches = () => fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('portable-doc-dry-run-')).sort();
function snapshot() {
  const files = {};
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : (files[path.relative(tmp, path.join(dir, e.name))] = fs.readFileSync(path.join(dir, e.name), 'base64'))));
  walk(tmp);
  return { files, scratches: scratches() };
}
async function dry(args) {
  const before = snapshot();
  const r = await call(args);
  assert.deepEqual(snapshot(), before, 'a dry run writes nothing and leaves no temporary folder');
  return r;
}

const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
fs.mkdirSync(at('notes'));
fs.writeFileSync(at('notes/a.md'), '# Alpha\n\nSee [beta](./b.md).\n');
fs.writeFileSync(at('notes/b.md'), '# Beta\n\nPlain words.\n');
fs.writeFileSync(at('notes/c.md'), `# Gamma\n\n![dot](data:image/png;base64,${DOT})\n`);
const IMAGE = /c-images[/\\][0-9a-f]+\.png$/;

test('import notes/ -o docs/ --dry-run prints a row per note, its image, and a total, writing nothing', async () => {
  const r = await dry(['import', at('notes'), '-o', at('docs'), '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(`${at('notes/a.md')} (markdown) -> ${at('docs/a.json')}: new, 1 notice (link_to_doc 1)\n`), r.stdout);
  assert.ok(r.stdout.includes(`${at('notes/b.md')} (markdown) -> ${at('docs/b.json')}: new, 0 notices\n`), r.stdout);
  assert.ok(r.stdout.includes(`${at('notes/c.md')} (markdown) -> ${at('docs/c.json')}: new, 0 notices\n  ${at('docs/c-images')}`), r.stdout);
  assert.match(r.stdout, /c-images[/\\][0-9a-f]+\.png: new\n/);
  assert.match(r.stdout, /^dry run: 3 inputs, 4 files to write \(4 new, 0 changed, 0 same\), 1 notice; nothing written$/m);
  assert.equal(fs.existsSync(at('docs')), false);
});

test('import --dry-run --json gives the rows, and says same or changed once the docs exist', async () => {
  const r = await dry(['import', at('notes'), '-o', at('docs'), '--dry-run', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  assert.equal(got.ok, true);
  assert.equal(got.dryRun, true);
  assert.deepEqual(got.files.map((f) => [f.file, f.format, f.output, f.state, f.notices, f.attachments.length]), [
    [at('notes/a.md'), 'markdown', at('docs/a.json'), 'new', { link_to_doc: 1 }, 0],
    [at('notes/b.md'), 'markdown', at('docs/b.json'), 'new', {}, 0],
    [at('notes/c.md'), 'markdown', at('docs/c.json'), 'new', {}, 1],
  ]);
  assert.match(got.files[2].attachments[0].path, IMAGE);
  assert.deepEqual(got.other, []);
  assert.deepEqual(got.total, { inputs: 3, files: 4, new: 4, changed: 0, same: 0, notices: 1 });

  assert.equal((await call(['import', at('notes'), '-o', at('docs')])).status, 0);
  fs.writeFileSync(at('notes/b.md'), '# Beta\n\nOther words.\n');
  const again = JSON.parse((await dry(['import', at('notes'), '-o', at('docs'), '--dry-run', '--json'])).stdout);
  assert.deepEqual(again.files.map((f) => f.state), ['same', 'changed', 'same']);
  assert.equal(again.files[2].attachments[0].state, 'same');
  fs.writeFileSync(at('notes/b.md'), '# Beta\n\nPlain words.\n');
  fs.rmSync(at('docs'), { recursive: true });
});

test('convert notes/ site/ --to markdown --dry-run lists each output and the image beside it, writing nothing', async () => {
  const r = await dry(['convert', at('notes'), at('site'), '--to', 'markdown', '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(`${at('notes/a.md')} (markdown to markdown) -> ${at('site/a.md')}: new, 0 notices\n`), r.stdout);
  assert.match(r.stdout, /^dry run: 3 inputs, 4 files to write \(4 new, 0 changed, 0 same\), 0 notices; nothing written$/m);
  const got = JSON.parse((await dry(['convert', at('notes'), at('site'), '--to', 'markdown', '--dry-run', '--json'])).stdout);
  assert.deepEqual(got.files.map((f) => [f.file, f.format, f.to, f.output, f.state, f.attachments.length]), [
    [at('notes/a.md'), 'markdown', 'markdown', at('site/a.md'), 'new', 0],
    [at('notes/b.md'), 'markdown', 'markdown', at('site/b.md'), 'new', 0],
    [at('notes/c.md'), 'markdown', 'markdown', at('site/c.md'), 'new', 1],
  ]);
  assert.match(got.files[2].attachments[0].path, IMAGE);
  assert.equal(path.dirname(path.dirname(got.files[2].attachments[0].path)), at('site'));
  assert.equal(fs.existsSync(at('site')), false);
});

test('convert one file --dry-run names both formats and the image it would write beside the output', async () => {
  const got = JSON.parse((await dry(['convert', at('notes/c.md'), at('out/c.tex'), '--dry-run', '--json'])).stdout);
  assert.deepEqual(got.files.map((f) => [f.format, f.to, f.output, f.state]), [['markdown', 'latex', at('out/c.tex'), 'new']]);
  assert.match(got.files[0].attachments[0].path, IMAGE);
  assert.equal(fs.existsSync(at('out')), false);
});

test('--dry-run needs somewhere to write and does not go with --check, --watch or stdout', async () => {
  assert.equal((await dry(['import', at('notes'), '--dry-run'])).status, 2);
  assert.equal((await dry(['import', at('notes'), '-o', at('docs'), '--dry-run', '--check'])).status, 2);
  assert.equal((await dry(['import', at('notes/a.md'), '-o', at('notes/a.md'), '--dry-run'])).status, 2);
  assert.equal((await dry(['convert', at('notes/a.md'), '-', '--to', 'markdown', '--dry-run'])).status, 2);
  assert.equal((await dry(['convert', at('notes'), at('site'), '--to', 'markdown', '--dry-run', '--watch'])).status, 2);
});
