// SPDX-License-Identifier: Apache-2.0
// import and convert --dry-run run as ever into a temporary folder and list each file they would write,
// with the formats picked, the notice counts and new, changed or unchanged, writing nothing themselves.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-dry-run-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// A PNG's signature and IHDR: enough for a notebook's image output.
function png() {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(2, 16);
  b.writeUInt32BE(3, 20);
  return b.toString('base64');
}

// Three notes: two Org files and a notebook whose one output is a picture (written beside its doc) and HTML (left out, noticed).
const NOTEBOOK = {
  nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { language: 'python' } },
  cells: [{ cell_type: 'code', source: ['plot()'], metadata: {}, outputs: [{ output_type: 'display_data', metadata: {}, data: { 'image/png': png(), 'text/html': '<b>plot</b>' } }] }],
};
let n = 0;
function notes() {
  const dir = path.join(tmp, `run-${n++}`);
  fs.mkdirSync(path.join(dir, 'notes'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'notes', 'a.org'), '#+TITLE: Harbour\n\n* Tides\n\nHigh water at noon.\n');
  fs.writeFileSync(path.join(dir, 'notes', 'b.org'), '#+TITLE: Boats\n\n* Moorings\n\nTwo buoys.\n');
  fs.writeFileSync(path.join(dir, 'notes', 'c.ipynb'), JSON.stringify(NOTEBOOK));
  return dir;
}

/** Every file under `dir` with its bytes, to show nothing was written. */
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else out[path.relative(dir, f)] = fs.readFileSync(f, 'base64');
    }
  };
  walk(dir);
  return out;
}

test('import --dry-run lists each note with its format, doc and notices, and the image it would copy, writing nothing', async () => {
  const dir = notes();
  const before = snapshot(dir);
  const docs = path.join(dir, 'docs');
  const r = await call(['import', path.join(dir, 'notes'), '-o', docs, '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(snapshot(dir), before);
  assert.equal(fs.existsSync(docs), false);
  const lines = r.stdout.trimEnd().split('\n');
  assert.match(lines.find((l) => l.startsWith(path.join(dir, 'notes', 'a.org'))), new RegExp(`\\(org\\) -> ${path.join(docs, 'a.json')}: new, `));
  assert.match(lines.find((l) => l.startsWith(path.join(dir, 'notes', 'b.org'))), new RegExp(`\\(org\\) -> ${path.join(docs, 'b.json')}: new, `));
  assert.match(lines.find((l) => l.startsWith(path.join(dir, 'notes', 'c.ipynb'))), new RegExp(`\\(notebook\\) -> ${path.join(docs, 'c.json')}: new, 1 notice \\(notebook_html_left_out x1\\)`));
  assert.ok(lines.some((l) => new RegExp(`^  \\+ ${path.join(docs, 'c-cell-')}\\d+\\.png: new$`).test(l)), r.stdout);
  assert.match(lines.at(-1), /^total: 3 inputs, 4 files to write \(4 new, 0 changed, 0 unchanged\), \d+ notices?; nothing written$/);
});

test('import --dry-run --json gives the same rows, and says unchanged and changed against docs already there', async () => {
  const dir = notes();
  const docs = path.join(dir, 'docs');
  const r = await call(['import', path.join(dir, 'notes'), '-o', docs, '--dry-run', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const plan = JSON.parse(r.stdout);
  assert.deepEqual(plan.files.map((f) => [path.basename(f.input), f.format, path.basename(f.output), f.state]), [['a.org', 'org', 'a.json', 'new'], ['b.org', 'org', 'b.json', 'new'], ['c.ipynb', 'notebook', 'c.json', 'new']]);
  assert.deepEqual(plan.files[2].notices, { notebook_html_left_out: 1 });
  assert.equal(plan.files[2].attachments.length, 1);
  assert.match(plan.files[2].attachments[0].output, /c-cell-\d+\.png$/);
  assert.deepEqual(plan.others, []);
  assert.deepEqual({ ...plan.total, notices: 0 }, { inputs: 3, files: 4, new: 4, changed: 0, unchanged: 0, notices: 0, failed: 0 });
  assert.equal(fs.existsSync(docs), false);

  // Imported for real, then a doc edited by hand: a dry run again sees what is there.
  assert.equal((await call(['import', path.join(dir, 'notes'), '-o', docs, '--json'])).status, 0);
  fs.writeFileSync(path.join(docs, 'b.json'), '{"blocks":[]}\n');
  const before = snapshot(dir);
  const again = JSON.parse((await call(['import', path.join(dir, 'notes'), '-o', docs, '--dry-run', '--json'])).stdout);
  assert.deepEqual(again.files.map((f) => f.state), ['unchanged', 'changed', 'unchanged']);
  assert.equal(again.files[2].attachments[0].state, 'unchanged');
  assert.deepEqual(snapshot(dir), before);
});

test('import --dry-run of one file lists its doc; without -o, or with --check, it is a usage error', async () => {
  const dir = notes();
  const r = await call(['import', path.join(dir, 'notes', 'c.ipynb'), '-o', path.join(dir, 'out', 'c.json'), '--dry-run', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const plan = JSON.parse(r.stdout);
  assert.deepEqual(plan.files.map((f) => [f.format, f.output, f.state]), [['notebook', path.join(dir, 'out', 'c.json'), 'new']]);
  assert.match(plan.files[0].attachments[0].output, new RegExp(`^${path.join(dir, 'out', 'c-cell-')}\\d+\\.png$`));
  assert.equal(fs.existsSync(path.join(dir, 'out')), false);
  assert.equal((await call(['import', path.join(dir, 'notes', 'a.org'), '--dry-run'])).status, 2);
  assert.equal((await call(['import', path.join(dir, 'notes'), '-o', path.join(dir, 'docs'), '--dry-run', '--check'])).status, 2);
});

test('convert --dry-run lists each input with the formats picked, its output and the image beside it, writing nothing', async () => {
  const dir = notes();
  const before = snapshot(dir);
  const site = path.join(dir, 'site');
  const r = await call(['convert', path.join(dir, 'notes'), site, '--to', 'markdown', '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(snapshot(dir), before);
  assert.equal(fs.existsSync(site), false);
  const lines = r.stdout.trimEnd().split('\n');
  assert.match(lines.find((l) => l.startsWith(path.join(dir, 'notes', 'a.org'))), new RegExp(`\\(org -> markdown\\) -> ${path.join(site, 'a.md')}: new, `));
  assert.match(lines.find((l) => l.startsWith(path.join(dir, 'notes', 'c.ipynb'))), new RegExp(`\\(ipynb -> markdown\\) -> ${path.join(site, 'c.md')}: new, 1 notice \\(notebook_html_left_out x1\\)`));
  assert.ok(lines.some((l) => new RegExp(`^  \\+ ${path.join(site, 'c-cell-')}\\d+\\.png: new$`).test(l)), r.stdout);
  assert.match(lines.at(-1), /^total: 3 inputs, 4 files to write \(4 new, 0 changed, 0 unchanged\)/);

  const json = JSON.parse((await call(['convert', path.join(dir, 'notes'), site, '--to', 'markdown', '--dry-run', '--json'])).stdout);
  assert.deepEqual(json.files.map((f) => [path.basename(f.input), f.format, f.to, path.basename(f.output), f.state]), [['a.org', 'org', 'markdown', 'a.md', 'new'], ['b.org', 'org', 'markdown', 'b.md', 'new'], ['c.ipynb', 'ipynb', 'markdown', 'c.md', 'new']]);
  assert.deepEqual(json.files[2].notices, { notebook_html_left_out: 1 });
  assert.equal(json.files[2].attachments.length, 1);
  assert.deepEqual(snapshot(dir), before);
  assert.equal((await call(['convert', path.join(dir, 'notes', 'a.org'), path.join(dir, 'a.md'), '--dry-run', '--report'])).status, 2);
});
