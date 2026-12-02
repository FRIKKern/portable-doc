// No command writes anywhere it was not told to. Each writing command runs in-process in a sealed temp
// folder: its sample inputs in work/ (the working folder), a fake HOME in home/ and a fake TMPDIR in tmp/.
// Every file's path, size and hash there is taken before and after; the only differences allowed are under
// work/out/ (where each run's output goes) and the files the row names, the ones the command documents it
// rewrites (--write and --fix targets, a renamed file, the git hook). Nothing may be left in TMPDIR.
// A command whose file (or a helper it imports) writes files needs a row below, or this test fails.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { COMMAND_FILE } from './registry.js';

// Each writing command: its runs, as [args, the files under work/ besides out/ it may write]. Paths are from work/.
const WRITES = {
  apply: [[['apply', 'docs/guide.json', '--ops', 'ops.json', '-o', 'out/applied.json'], []]],
  book: [[['book', 'docs', '-o', 'out/book.epub'], []]],
  check: [
    [['check', 'docs/guide.json', '--sarif', '-o', 'out/check.sarif'], []],
    [['check', 'old.json', '--fix'], ['old.json']],
  ],
  convert: [[['convert', 'note.md', 'out/note.html'], []]],
  diff: [[['diff', 'docs/guide.json', 'docs/other.json', '--html', '-o', 'out/diff.html'], []]],
  feed: [[['feed', 'docs', '--base-url', 'https://example.org/', '-o', 'out/feed.xml'], []]],
  format: [[['format', 'docs/guide.json', '--write'], ['docs/guide.json']]],
  graph: [[['graph', 'docs', '--doc', '-o', 'out/map.json'], []]],
  hook: [[['hook', 'install'], ['.git/hooks', '.git/hooks/pre-commit']]],
  ids: [[['ids', 'docs/guide.json', '--write'], ['docs/guide.json']]],
  images: [[['images', '--sizes', '--write', 'docs/pic.json'], ['docs/pic.json']]],
  import: [[['import', 'note.md', '-o', 'out/note.json'], []]],
  init: [[['init', 'out', '--no-hook'], []]],
  links: [[['links', 'docs/broken.json', '--check', '--fix'], ['docs/broken.json']]],
  lint: [[['lint', 'docs/jumpy.json', '--fix', '--write'], ['docs/jumpy.json']]],
  merge: [[['merge', 'docs/guide.json', 'docs/other.json', '-o', 'out/merged.json'], []]],
  'move-section': [[['move-section', 'docs/guide.json', '#use', 'docs/other.json', '--root', 'docs'], ['docs/guide.json', 'docs/other.json']]],
  new: [[['new', 'out/new.json', '--title', 'Fresh'], []]],
  relink: [[['relink', './other.json', './moved.json', 'docs/guide.json', '--write'], ['docs/guide.json']]],
  rename: [[['rename', 'docs/other.json', 'docs/renamed.json', '--root', 'docs'], ['docs/other.json', 'docs/renamed.json', 'docs/guide.json']]],
  render: [[['render', 'docs/guide.json', '--format', 'html', '-o', 'out/guide.html'], []]],
  replace: [[['replace', 'Words', 'Lines', 'docs/guide.json', '--write'], ['docs/guide.json']]],
  report: [[['report', 'docs', '-o', 'out/report.html'], []]],
  schema: [[['schema', '-o', 'out/schema.json'], []]],
  section: [[['section', 'docs/guide.json', '#install', '--replace', 'part.md', '--write'], ['docs/guide.json']]],
  set: [[['set', 'docs/guide.json', 'intro', 'text=Changed', '-o', 'out/set.json'], []]],
  split: [[['split', 'docs/guide.json', '-o', 'out/split'], []]],
  strings: [[['strings', 'export', 'docs/guide.json', '--to', 'nb', '-o', 'out/guide.xlf'], []]],
  toc: [[['toc', 'docs/guide.json', '--write'], ['docs/guide.json']]],
  upgrade: [[['upgrade', 'old.json', '--write'], ['old.json']]],
};

// A call that writes, removes or links a file: in a command file, or a helper module it imports.
const WRITE_CALL = /\b(writeFileSync|writeFile|appendFileSync|mkdirSync|mkdtempSync|copyFileSync|cpSync|renameSync|rmSync|unlinkSync|symlinkSync|chmodSync|createWriteStream)\s*\(/;
const COMMANDS = new URL('./commands/', import.meta.url);

/** The commands whose own file, or a helper (not another command) it imports, writes files. */
function writingCommands() {
  const out = [];
  for (const file of fs.readdirSync(COMMANDS).filter((f) => COMMAND_FILE.test(f)).sort()) {
    const source = fs.readFileSync(new URL(file, COMMANDS), 'utf8');
    const helpers = [...source.matchAll(/from\s+'(\.\.\/[^']+\.js)'/g)].map((m) => m[1]).filter((h) => !h.startsWith('../commands/'));
    if (WRITE_CALL.test(source) || helpers.some((h) => WRITE_CALL.test(fs.readFileSync(new URL(h, COMMANDS), 'utf8')))) out.push(file.slice(0, -'.js'.length));
  }
  return out;
}

// A PNG header image-size.js reads (IHDR width and height).
function png(width, height) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}
const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });

// The sample inputs, written compact so format --write has a layout to change.
const INPUTS = {
  'docs/guide.json': {
    title: 'Guide',
    meta: { date: '2026-11-02' },
    blocks: [
      { id: 'intro', type: 'heading', level: 1, text: 'Guide' },
      { type: 'paragraph', text: 'Words to read.' },
      { id: 'install', type: 'heading', level: 2, text: 'Install' },
      linked('See the other page', './other.json'),
      { id: 'use', type: 'heading', level: 2, text: 'Use' },
      { type: 'paragraph', text: 'More words.' },
    ],
  },
  'docs/other.json': { title: 'Other', meta: { date: '2026-11-01' }, blocks: [{ type: 'heading', level: 1, text: 'Other' }, { type: 'paragraph', text: 'Elsewhere.' }] },
  'docs/broken.json': { title: 'Broken', blocks: [linked('Gone', './othr.json')] },
  'docs/jumpy.json': { title: 'Jumpy', blocks: [{ type: 'heading', level: 1, text: 'Top' }, { type: 'heading', level: 3, text: 'Deep' }, { type: 'paragraph', text: 'Under.' }] },
  'docs/pic.json': { title: 'Picture', blocks: [{ type: 'image', src: './map.png', alt: 'Map' }] },
  'old.json': { blocks: [{ type: 'code', code: 'echo moor' }] },
  'ops.json': [{ op: 'patch-block', id: 'intro', patch: { text: 'Guide again' } }],
};
const NOTE = `# Note\n\n![a dot](data:image/png;base64,${png(2, 3).toString('base64')})\n\nSome words.\n`;

/** A fresh sealed folder: { root, work, home, tmp }, the inputs in work/ and an empty work/out/. */
function seal(git) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pd-writes-only-')));
  const [work, home, tmp] = ['work', 'home', 'tmp'].map((d) => path.join(root, d));
  for (const d of [work, home, tmp, path.join(work, 'docs'), path.join(work, 'out')]) fs.mkdirSync(d, { recursive: true });
  for (const [name, doc] of Object.entries(INPUTS)) fs.writeFileSync(path.join(work, name), JSON.stringify(doc));
  fs.writeFileSync(path.join(work, 'docs/map.png'), png(4, 3));
  fs.writeFileSync(path.join(work, 'note.md'), NOTE);
  fs.writeFileSync(path.join(work, 'part.md'), '## Install\n\nNew steps.\n');
  if (git) assert.equal(spawnSync('git', ['init', '-q'], { cwd: work }).status, 0, 'git init');
  return { root, work, home, tmp };
}

/** Every entry under `dir`, path (from `dir`, with /) to what it is: a folder, a link and its target, or a file's size and hash. */
function snapshot(dir, base = dir, out = new Map()) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const at = path.join(dir, entry.name);
    const key = path.relative(base, at).split(path.sep).join('/');
    if (entry.isSymbolicLink()) out.set(key, `link ${fs.readlinkSync(at)}`);
    else if (entry.isDirectory()) {
      out.set(key, 'folder');
      snapshot(at, base, out);
    } else {
      const data = fs.readFileSync(at);
      out.set(key, `${data.length} ${crypto.createHash('sha256').update(data).digest('hex')}`);
    }
  }
  return out;
}

/** The paths created, changed or removed between two snapshots. */
const changes = (before, after) => [...new Set([...before.keys(), ...after.keys()])].filter((k) => before.get(k) !== after.get(k)).sort();

const ENV = ['HOME', 'USERPROFILE', 'TMPDIR', 'TMP', 'TEMP', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME'];

/**
 * Run `act` in a sealed folder, in work/ with HOME and TMPDIR pointed at it: { status, stderr, wrote, stray, left },
 * wrote the changes it may make, stray the changes outside them, left what is in TMPDIR after.
 */
async function sealed(act, may = [], { git = false } = {}) {
  const box = seal(git);
  const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  const cwd = process.cwd();
  const before = snapshot(box.root);
  let r;
  try {
    for (const k of ENV) delete process.env[k];
    Object.assign(process.env, { HOME: box.home, USERPROFILE: box.home, TMPDIR: box.tmp, TMP: box.tmp, TEMP: box.tmp });
    process.chdir(box.work);
    r = await act();
  } finally {
    process.chdir(cwd);
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
  const allowed = (p) => p === 'work/out' || p.startsWith('work/out/') || may.some((m) => p === `work/${m}`);
  const changed = changes(before, snapshot(box.root));
  const left = [...snapshot(box.tmp).keys()].map((k) => `tmp/${k}`);
  fs.rmSync(box.root, { recursive: true, force: true });
  return { ...r, wrote: changed.filter(allowed), stray: changed.filter((p) => !allowed(p)), left };
}

/** `args` run in-process as the binary runs them. */
async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('every command that writes files has a row, and every row is a command that writes', () => {
  const writers = writingCommands();
  // No skip-pass (Z8): the scan finds the writers it was written against.
  assert.ok(writers.length >= 30, `only ${writers.length} writing commands found`);
  assert.deepEqual(writers.filter((c) => !(c in WRITES)), [], 'writing commands with no row in WRITES: give each its runs and the files it may touch');
  assert.deepEqual(Object.keys(WRITES).filter((c) => !writers.includes(c)), [], 'rows in WRITES for commands that write nothing');
});

for (const [command, runs] of Object.entries(WRITES)) {
  for (const [args, may] of runs) {
    test(`${args.join(' ')} writes only its output${may.length ? ` and ${may.join(', ')}` : ''}`, async () => {
      const r = await sealed(() => call(args), may, { git: command === 'hook' });
      assert.notEqual(r.status, 2, `${command} failed: ${r.stderr}`);
      // No skip-pass (Z8): the run wrote something, under out/ or to a file it names.
      assert.ok(r.wrote.length > 0, `${command} wrote nothing (exit ${r.status}): ${r.stderr}`);
      assert.deepEqual(r.stray, [], `${command} created, changed or removed files outside its output`);
      assert.deepEqual(r.left, [], `${command} left files in TMPDIR`);
    });
  }
}

test('the seal catches a file left in TMPDIR, one in HOME and one beside the input, naming each', async () => {
  const r = await sealed(async () => {
    fs.writeFileSync(path.join(os.tmpdir(), 'left-behind.tmp'), 'x');
    fs.mkdirSync(path.join(os.homedir(), '.cache'));
    fs.writeFileSync(path.join(os.homedir(), '.cache', 'pd.json'), '{}');
    fs.writeFileSync('docs/map-copy.png', png(1, 1));
    fs.writeFileSync('out/fine.json', '{}');
    fs.appendFileSync('old.json', ' ');
  });
  assert.deepEqual(r.wrote, ['work/out/fine.json']);
  assert.deepEqual(r.stray, ['home/.cache', 'home/.cache/pd.json', 'tmp/left-behind.tmp', 'work/docs/map-copy.png', 'work/old.json']);
  assert.deepEqual(r.left, ['tmp/left-behind.tmp']);
  assert.deepEqual((await sealed(async () => fs.appendFileSync('old.json', ' '), ['old.json'])).stray, [], 'a file the row names may change');
});
