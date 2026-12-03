// SPDX-License-Identifier: Apache-2.0
// import and convert --dry-run run the same code into a temporary folder and list each file they would write,
// its format, state and notice counts, writing nothing beside the output.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-dry-run-test-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

/** Every file under `root` with its bytes, so a run that writes anything changes it. */
function tree(root, rel = '') {
  return fs.readdirSync(path.join(root, rel), { withFileTypes: true }).flatMap((e) => {
    const name = path.join(rel, e.name);
    return e.isDirectory() ? [[`${name}/`, ''], ...tree(root, name)] : [[name, fs.readFileSync(path.join(root, name)).toString('base64')]];
  });
}

// Three notes: one links to another (a link_to_doc notice, in a folder import), one keeps a shortcode as text (a notice
// convert gives too), one holds a pasted png (written beside its doc as an image).
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const notes = path.join(tmp, 'notes');
fs.mkdirSync(notes);
fs.writeFileSync(path.join(notes, 'a.md'), '# Tides\n\nSee [the harbour](./b.md).\n');
fs.writeFileSync(path.join(notes, 'b.md'), '# Harbour\n\n{{< gist spf13 7896402 >}}\n\nHigh water at noon.\n');
fs.writeFileSync(path.join(notes, 'c.md'), `# Chart\n\n![chart](data:image/png;base64,${PNG})\n`);
const docs = path.join(tmp, 'docs');
const site = path.join(tmp, 'site');

test('import <folder> -o <folder> --dry-run prints three rows with formats, docs and notice counts and the image, writing nothing', async () => {
  const before = tree(tmp);
  const r = await call(['import', notes, '-o', docs, '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(tree(tmp), before, 'the dry run wrote nothing');
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 5, r.stdout);
  assert.equal(lines[0], `${path.join(notes, 'a.md')} (markdown) -> ${path.join(docs, 'a.json')}: new, 1 notice (link_to_doc x1)`);
  assert.equal(lines[1], `${path.join(notes, 'b.md')} (markdown) -> ${path.join(docs, 'b.json')}: new, 1 notice (shortcode_kept_as_text x1)`);
  assert.equal(lines[2], `${path.join(notes, 'c.md')} (markdown) -> ${path.join(docs, 'c.json')}: new, 0 notices`);
  assert.match(lines[3], new RegExp(`^  ${path.join(docs, 'c-images')}/[0-9a-f]+\\.png: new$`));
  assert.equal(lines[4], 'total: 3 inputs, 4 files (4 new, 0 would change, 0 same), 2 notices; nothing written');
});

test('import --dry-run --json gives the same rows; after a real import a changed note would change and the rest are the same', async () => {
  const dry = await call(['import', notes, '-o', docs, '--dry-run', '--json']);
  assert.equal(dry.status, 0, dry.stderr);
  const got = JSON.parse(dry.stdout);
  assert.equal(got.ok, true);
  assert.deepEqual(got.files.map((f) => [path.basename(f.input), f.format, path.relative(docs, f.output), f.state, f.notices]), [
    ['a.md', 'markdown', 'a.json', 'missing', { link_to_doc: 1 }],
    ['b.md', 'markdown', 'b.json', 'missing', { shortcode_kept_as_text: 1 }],
    ['c.md', 'markdown', 'c.json', 'missing', {}],
  ]);
  assert.equal(got.attachments.length, 1);
  assert.match(path.relative(docs, got.attachments[0].output), /^c-images[/\\][0-9a-f]+\.png$/);
  assert.equal(got.attachments[0].state, 'missing');
  assert.equal(fs.existsSync(docs), false);

  assert.equal((await call(['import', notes, '-o', docs])).status, 0);
  fs.writeFileSync(path.join(notes, 'b.md'), '# Harbour\n\n{{< gist spf13 7896402 >}}\n\nLow water at six.\n');
  const before = tree(tmp);
  const again = JSON.parse((await call(['import', notes, '-o', docs, '--dry-run', '--json'])).stdout);
  assert.deepEqual(tree(tmp), before);
  assert.deepEqual(again.files.map((f) => f.state), ['same', 'differs', 'same']);
  assert.equal(again.attachments[0].state, 'same');
});

test('import --dry-run of one file lists its doc and image; it needs -o, and goes with neither --check nor --watch', async () => {
  const before = tree(tmp);
  const r = await call(['import', path.join(notes, 'c.md'), '-o', path.join(tmp, 'one', 'c.json'), '--dry-run', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(tree(tmp), before);
  const got = JSON.parse(r.stdout);
  assert.deepEqual(got.files.map((f) => [f.format, f.output, f.state]), [['markdown', path.join(tmp, 'one', 'c.json'), 'missing']]);
  assert.match(got.attachments[0].output, /[/\\]one[/\\]c-images[/\\][0-9a-f]+\.png$/);
  for (const extra of [[], ['-o', docs, '--check'], ['-o', docs, '--watch']]) assert.equal((await call(['import', notes, '--dry-run', ...extra])).status, 2, extra.join(' '));
});

test('convert <folder> <folder> --dry-run does the same: three rows, the image beside the output, nothing written; --json rows match', async () => {
  const before = tree(tmp);
  const r = await call(['convert', notes, site, '--to', 'latex', '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(tree(tmp), before, 'the dry run wrote nothing');
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 5, r.stdout);
  assert.equal(lines[0], `${path.join(notes, 'a.md')} (markdown) -> ${path.join(site, 'a.tex')}: new, 0 notices`);
  assert.equal(lines[1], `${path.join(notes, 'b.md')} (markdown) -> ${path.join(site, 'b.tex')}: new, 1 notice (shortcode_kept_as_text x1)`);
  assert.match(lines[3], new RegExp(`^  ${path.join(site, 'c-images')}/[0-9a-f]+\\.png: new$`));
  assert.equal(lines[4], 'total: 3 inputs, 4 files (4 new, 0 would change, 0 same), 1 notice; nothing written');

  const json = await call(['convert', notes, site, '--to', 'latex', '--dry-run', '--json']);
  assert.equal(json.status, 0, json.stderr);
  const got = JSON.parse(json.stdout);
  assert.deepEqual(got.files.map((f) => [path.basename(f.input), f.format, path.relative(site, f.output), f.state, f.notices]), [
    ['a.md', 'markdown', 'a.tex', 'missing', {}],
    ['b.md', 'markdown', 'b.tex', 'missing', { shortcode_kept_as_text: 1 }],
    ['c.md', 'markdown', 'c.tex', 'missing', {}],
  ]);
  assert.equal(got.attachments.length, 1);
  assert.deepEqual(tree(tmp), before);
  assert.equal((await call(['convert', path.join(notes, 'a.md'), '-', '--to', 'latex', '--dry-run'])).status, 2);
});
