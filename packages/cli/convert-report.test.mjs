// SPDX-License-Identifier: Apache-2.0
// convert --report gathers what each file lost on the way (import notices, render losses) into one table, lossiest first.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-convert-report-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// Three notes: a gist shortcode the import keeps as text (one notice each) twice, once, and none.
const notes = path.join(tmp, 'notes');
fs.mkdirSync(notes);
fs.writeFileSync(path.join(notes, 'a-clean.md'), '# Clean\n\nThe tide turns at noon.\n');
fs.writeFileSync(path.join(notes, 'b-some.md'), '# Some\n\n{{< gist spf13 7896402 >}}\n\nHigh water.\n');
fs.writeFileSync(path.join(notes, 'c-noisy.md'), '# Noisy\n\n{{< gist spf13 7896402 >}}\n\nLow water.\n\n{{< gist spf13 1234567 >}}\n');
const out = (name) => path.join(tmp, name);

test('a folder to LaTeX with --report: one table, the noisy note first with its notice code and count, the clean one at zero, and a total', async () => {
  const r = await call(['convert', notes, out('tex'), '--to', 'latex', '--report']);
  assert.equal(r.status, 0, r.stderr);
  // The conversion itself is the same: each file written, one line each, the notices still on stderr.
  for (const name of ['a-clean', 'b-some', 'c-noisy']) assert.ok(fs.existsSync(path.join(out('tex'), `${name}.tex`)), name);
  assert.match(r.stdout, /a-clean\.md -> .*a-clean\.tex\n/);
  assert.match(r.stderr, /c-noisy\.md:\d+: shortcode_kept_as_text at /);
  const lines = r.stdout.split('\n');
  const head = lines.findIndex((l) => /^file +notices +losses +worst$/.test(l));
  assert.notEqual(head, -1, r.stdout);
  const rows = lines.slice(head + 1, head + 4);
  assert.match(rows[0], /c-noisy\.md +2 +0 +shortcode_kept_as_text x2$/);
  assert.match(rows[1], /b-some\.md +1 +0 +shortcode_kept_as_text x1$/);
  assert.match(rows[2], /a-clean\.md +0 +0$/);
  assert.equal(lines[head + 4], 'total: 3 files, 2 lost something; 3 notices, 0 losses');
});

test('--json gives the same files in the same order, and --strict exits 1 when any file lost anything', async () => {
  const r = await call(['convert', notes, out('json'), '--to', 'latex', '--report', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const { files } = JSON.parse(r.stdout);
  assert.deepEqual(files.map((f) => [path.basename(f.input), path.basename(f.output), f.notices, f.losses]), [
    ['c-noisy.md', 'c-noisy.tex', { shortcode_kept_as_text: 2 }, []],
    ['b-some.md', 'b-some.tex', { shortcode_kept_as_text: 1 }, []],
    ['a-clean.md', 'a-clean.tex', {}, []],
  ]);
  const strict = await call(['convert', notes, out('strict'), '--to', 'latex', '--report', '--strict']);
  assert.equal(strict.status, 1, strict.stderr);
  assert.match(strict.stdout, /total: 3 files/);
  const clean = await call(['convert', path.join(notes, 'a-clean.md'), out('clean.tex'), '--report', '--strict']);
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /a-clean\.md +0 +0\ntotal: 1 file, 0 lost something; 0 notices, 0 losses\n$/);
});

test('a round-trip Markdown loss is the file loss, its block path and reason the worst; the exit and stderr stay as they were', async () => {
  const doc = path.join(tmp, 'cover.json');
  fs.writeFileSync(doc, JSON.stringify([{ type: 'heading', level: 1, text: 'Hi', id: 'h' }, { type: 'image', src: 'https://example.com/a.png', alt: 'A', id: 'cover' }]));
  const reason = 'a portabledoc fence may not hold its type, or a block in it';
  const plain = await call(['convert', doc, out('plain.md'), '--round-trip']);
  assert.equal(plain.status, 3, plain.stderr);
  const json = await call(['convert', doc, out('cover.md'), '--round-trip', '--report', '--json']);
  assert.deepEqual([json.status, json.stderr], [3, plain.stderr]);
  assert.deepEqual(JSON.parse(json.stdout).files.map((f) => [f.notices, f.losses]), [[{}, [{ path: '/blocks/1', reason }]]]);
  const table = await call(['convert', doc, out('cover.md'), '--round-trip', '--report', '--strict']);
  assert.equal(table.status, 1);
  assert.match(table.stdout, new RegExp(`cover\\.json +0 +1 +/blocks/1: ${reason}\\n`));
});

test('--json and --strict go with --report, and --report needs an output file', async () => {
  const md = path.join(notes, 'a-clean.md');
  for (const [args, said] of [[['--json'], /--json goes with --report/], [['--strict'], /--strict goes with --report/]]) {
    const r = await call(['convert', md, out('x.tex'), ...args]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, said);
  }
  const r = await call(['convert', md, '-', '--to', 'latex', '--report']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--report prints on stdout, so the output must be a file/);
});
