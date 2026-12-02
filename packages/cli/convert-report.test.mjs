// SPDX-License-Identifier: Apache-2.0
// convert --report: one table of what each file lost on the way, the lossiest first, with --json and --strict.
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
const put = (rel, text) => {
  const file = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const at = (rel) => path.join(tmp, rel);

// Synthetic notes: two shortcodes the import keeps as written, one, and none.
put('notes/a-clean.md', '# Tides\n\nThe tide turns at noon.\n');
put('notes/b-noisy.md', '# Boats\n\n{{< gist someone 1234 >}}\n\nBetween them.\n\n{{< tweet 5678 >}}\n');
put('notes/c-once.md', '# Docks\n\n{{< gist someone 9012 >}}\n');

test('convert a folder to LaTeX with --report prints the noisiest file first, its notice code and count, the clean file at zero', async () => {
  const plain = await call(['convert', at('notes'), at('plain'), '--to', 'latex']);
  const r = await call(['convert', at('notes'), at('out'), '--to', 'latex', '--report']);
  assert.equal(r.status, 0, r.stderr);
  // Nothing about the conversion changes: the same files, and stderr still says each notice as it comes.
  assert.equal(fs.readFileSync(at('out/b-noisy.tex'), 'utf8'), fs.readFileSync(at('plain/b-noisy.tex'), 'utf8'));
  assert.equal(r.stderr.split(at('out')).join(''), plain.stderr.split(at('plain')).join(''));
  assert.match(r.stderr, /shortcode_kept_as_text/);
  const table = r.stdout.split('\n').filter((l) => !l.includes(' -> '));
  assert.match(table[0], /^file\s+notices\s+losses\s+worst$/);
  assert.match(table[1], /b-noisy\.md\s+2\s+0\s+shortcode_kept_as_text x2$/);
  assert.match(table[2], /c-once\.md\s+1\s+0\s+shortcode_kept_as_text x1$/);
  assert.match(table[3], /a-clean\.md\s+0\s+0$/);
  assert.equal(table[4], '3 files, 2 lost something: 3 notices, 0 losses');
});

test('--report --json gives each file its input, output, notices by code and losses, in the same order', async () => {
  const r = await call(['convert', at('notes'), at('json'), '--to', 'latex', '--report', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const { files } = JSON.parse(r.stdout);
  assert.deepEqual(files.map((f) => path.basename(f.input)), ['b-noisy.md', 'c-once.md', 'a-clean.md']);
  assert.deepEqual(files[0].notices, { shortcode_kept_as_text: 2 });
  assert.deepEqual(files[2].notices, {});
  assert.deepEqual(files.map((f) => f.losses), [[], [], []]);
  assert.equal(path.basename(files[0].output), 'b-noisy.tex');
});

test('--report --strict exits 1 when any file lost something, 0 when none did', async () => {
  const r = await call(['convert', at('notes'), at('strict'), '--to', 'latex', '--report', '--strict']);
  assert.equal(r.status, 1, r.stderr);
  const clean = await call(['convert', at('notes/a-clean.md'), at('strict-one.tex'), '--report', '--strict']);
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /a-clean\.md\s+0\s+0\n1 file, 0 lost something: 0 notices, 0 losses\n$/);
});

test('a block round-trip Markdown does not keep is a loss, with its path and reason as the worst; --json or --strict without --report is a usage error', async () => {
  const doc = put('docs/cover.json', JSON.stringify([{ type: 'heading', level: 1, text: 'Hi', id: 'h' }, { type: 'image', src: 'https://example.com/a.png', alt: 'A', id: 'cover' }]));
  const r = await call(['convert', doc, at('docs/cover.md'), '--round-trip', '--report']);
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stdout, /cover\.json\s+0\s+1\s+\/blocks\/1: a portabledoc fence may not hold its type/);
  const j = JSON.parse((await call(['convert', doc, at('docs/cover2.md'), '--round-trip', '--report', '--json'])).stdout);
  assert.deepEqual(j.files[0].losses, [{ path: '/blocks/1', reason: 'a portabledoc fence may not hold its type, or a block in it' }]);
  assert.equal((await call(['convert', doc, at('docs/cover3.md'), '--round-trip', '--report', '--strict'])).status, 1);
  for (const flag of ['--json', '--strict']) {
    const u = await call(['convert', at('notes/a-clean.md'), at('u.tex'), flag]);
    assert.equal(u.status, 2);
    assert.match(u.stderr, new RegExp(`${flag} goes with --report`));
  }
});
