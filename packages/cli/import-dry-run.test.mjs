// SPDX-License-Identifier: Apache-2.0
// import and convert --dry-run run as usual but write nothing: one row per input with the format it was read as,
// its output, new, changed or same, its notices by code and each image it would write, then a total.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-dry-run-test-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// A 1x1 PNG, pasted into a note as a data: image, which import writes beside the doc.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

let n = 0;
/** A fresh folder of three notes, a.md with a link to b.md and a pasted image; docs/c.json already there. */
function notes() {
  const dir = path.join(tmp, `run-${n++}`);
  fs.mkdirSync(path.join(dir, 'notes'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'notes', 'a.md'), `# Harbour\n\nRead [the tides](./b.md) first.\n\n![A boat](data:image/png;base64,${PNG})\n`);
  fs.writeFileSync(path.join(dir, 'notes', 'b.md'), '# Tides\n\nHigh water at noon.\n');
  fs.writeFileSync(path.join(dir, 'notes', 'c.md'), '# Boats\n\nThree boats.\n');
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs', 'c.json'), '{}\n');
  return dir;
}

// A path as a pattern that matches it only.
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every file under `dir` with its bytes, so a run that wrote anything shows. */
const tree = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).sort().map((f) => [f, fs.statSync(path.join(dir, f)).isFile() ? fs.readFileSync(path.join(dir, f), 'utf8') : '/']));

test('import notes/ -o docs/ --dry-run lists three rows with formats, outputs, notices and the image, writing nothing', async () => {
  const dir = notes();
  const before = tree(dir);
  const r = await call(['import', path.join(dir, 'notes'), '-o', path.join(dir, 'docs'), '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(tree(dir), before);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 5, r.stdout);
  assert.equal(lines[0], `${path.join(dir, 'notes', 'a.md')} (markdown) -> ${path.join(dir, 'docs', 'a.json')}: new, 1 notice (link_to_doc 1)`);
  assert.match(lines[1], new RegExp(`^  \\+ ${literal(path.join(dir, 'docs', 'a-images'))}/[0-9a-f]{12}\\.png: new$`));
  assert.equal(lines[2], `${path.join(dir, 'notes', 'b.md')} (markdown) -> ${path.join(dir, 'docs', 'b.json')}: new, 0 notices`);
  assert.equal(lines[3], `${path.join(dir, 'notes', 'c.md')} (markdown) -> ${path.join(dir, 'docs', 'c.json')}: changed, 0 notices`);
  assert.equal(lines[4], 'total: 3 files, 1 attachment; 3 new, 1 changed, 0 same; 1 notice; nothing written');

  // After a real import the same dry run finds every file the same, and its --json rows say so.
  assert.equal((await call(['import', path.join(dir, 'notes'), '-o', path.join(dir, 'docs')])).status, 0);
  const after = tree(dir);
  const json = await call(['import', path.join(dir, 'notes'), '-o', path.join(dir, 'docs'), '--dry-run', '--json']);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(tree(dir), after);
  const { ok, files, others } = JSON.parse(json.stdout);
  assert.equal(ok, true);
  assert.deepEqual(others, []);
  assert.deepEqual(files.map((f) => [path.basename(f.input), f.format, path.basename(f.output), f.state, f.notices, f.attachments.length]), [
    ['a.md', 'markdown', 'a.json', 'same', { link_to_doc: 1 }, 1],
    ['b.md', 'markdown', 'b.json', 'same', {}, 0],
    ['c.md', 'markdown', 'c.json', 'same', {}, 0],
  ]);
  assert.equal(files[0].attachments[0].state, 'same');
  assert.ok(fs.existsSync(files[0].attachments[0].path), files[0].attachments[0].path);
});

// convert imports each file alone, so a link to another note is no link_to_doc here.
test('convert notes/ site/ --to markdown --dry-run does the same, and --json gives the rows', async () => {
  const dir = notes();
  const before = tree(dir);
  const args = ['convert', path.join(dir, 'notes'), path.join(dir, 'site'), '--to', 'markdown', '--dry-run'];
  const r = await call(args);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(tree(dir), before);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines[0], `${path.join(dir, 'notes', 'a.md')} (markdown -> markdown) -> ${path.join(dir, 'site', 'a.md')}: new, 0 notices`);
  assert.match(lines[1], new RegExp(`^  \\+ ${literal(path.join(dir, 'site', 'a-images'))}/[0-9a-f]{12}\\.png: new$`));
  assert.equal(lines.at(-1), 'total: 3 files, 1 attachment; 4 new, 0 changed, 0 same; 0 notices; nothing written');

  const json = await call([...args, '--json']);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(tree(dir), before);
  const { files } = JSON.parse(json.stdout);
  assert.deepEqual(files.map((f) => [path.basename(f.input), f.format, path.basename(f.output), f.state, f.attachments.length]), [
    ['a.md', 'markdown -> markdown', 'a.md', 'new', 1],
    ['b.md', 'markdown -> markdown', 'b.md', 'new', 0],
    ['c.md', 'markdown -> markdown', 'c.md', 'new', 0],
  ]);
});

test('--dry-run refuses what it cannot list: no -o, stdout, --watch and --check', async () => {
  const dir = notes();
  const refused = [
    [['import', path.join(dir, 'notes', 'a.md'), '--dry-run'], /--dry-run lists the files import would write, so it needs -o/],
    [['import', path.join(dir, 'notes'), '-o', path.join(dir, 'docs'), '--dry-run', '--check'], /--dry-run and --check do not go together/],
    [['convert', path.join(dir, 'notes', 'a.md'), '-', '--to', 'text', '--dry-run'], /the output must be a file/],
    [['convert', path.join(dir, 'notes', 'a.md'), path.join(dir, 'a.txt'), '--dry-run', '--watch'], /--dry-run and --watch do not go together/],
  ];
  for (const [args, said] of refused) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, said);
  }
});
