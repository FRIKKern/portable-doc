// SPDX-License-Identifier: Apache-2.0
// No command writes anywhere it was not told to. Each writing command runs in a sealed temp folder,
// HOME and TMPDIR pointed inside it, and every file there is snapshotted (path, size, hash) before
// and after: the only changes allowed are under the paths its row names, and TMPDIR ends empty.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { loadCommands } from './registry.js';

// The writing commands and what each may touch, as paths under the work folder (a folder covers all under it).
// The work folder holds docs/guide.json, docs/other.json, docs/img/map.png, note.md, install.md, ops.json and an empty out/.
const w = (rel) => path.join(process.cwd(), rel);
const ROWS = [
  ['apply', () => ['apply', w('docs/guide.json'), '--ops', w('ops.json'), '--write'], ['docs/guide.json']],
  ['book', () => ['book', w('docs/guide.json'), '-o', w('out/guide.epub')], ['out']],
  ['check', () => ['check', w('docs/guide.json'), w('docs/other.json'), '--sarif', '-o', w('out/check.sarif')], ['out']],
  ['check', () => ['check', w('docs'), '--fix'], ['docs/guide.json', 'docs/other.json']],
  ['completion', () => ['completion', 'bash'], []],
  ['convert', () => ['convert', w('note.md'), w('out/note.html')], ['out']],
  ['diff', () => ['diff', w('docs/guide.json'), w('docs/other.json'), '--html', '-o', w('out/diff.html')], ['out']],
  ['feed', () => ['feed', w('docs'), '--base-url', 'https://example.org', '-o', w('out/feed.xml')], ['out']],
  ['format', () => ['format', w('docs/guide.json'), '--write'], ['docs/guide.json']],
  ['graph', () => ['graph', w('docs'), '--doc', '-o', w('out/map.json')], ['out']],
  ['hook', () => ['hook', 'install'], ['.git/hooks']],
  ['ids', () => ['ids', w('docs/guide.json'), '--write'], ['docs/guide.json']],
  ['images', () => ['images', '--sizes', '--write', w('docs/guide.json')], ['docs/guide.json']],
  ['import', () => ['import', w('note.md'), '-o', w('out/note.json')], ['out']],
  ['lint', () => ['lint', '--fix', w('docs/guide.json'), '-o', w('out/fixed.json')], ['out']],
  ['merge', () => ['merge', w('docs/guide.json'), w('docs/other.json'), '-o', w('out/all.json')], ['out']],
  ['new', () => ['new', w('out/new.json'), '--title', 'Fresh'], ['out']],
  ['relink', () => ['relink', './other.json', './guide.json', w('docs/guide.json'), '--write'], ['docs/guide.json']],
  ['rename', () => ['rename', w('docs/other.json'), w('docs/moved.json'), '--root', w('docs')], ['docs/other.json', 'docs/moved.json', 'docs/guide.json']],
  ['render', () => ['render', w('docs/guide.json'), '--format', 'html', '-o', w('out/guide.html')], ['out']],
  ['replace', () => ['replace', 'Harbor', 'Harbour', w('docs/guide.json'), '--write'], ['docs/guide.json']],
  ['report', () => ['report', w('docs'), '-o', w('out/report.html'), '--no-config'], ['out']],
  ['schema', () => ['schema', '-o', w('out/schema.json')], ['out']],
  ['section', () => ['section', w('docs/guide.json'), '#install', '--replace', w('install.md'), '--write'], ['docs/guide.json']],
  ['set', () => ['set', w('docs/guide.json'), 'run', 'text=Run it now.', '--write'], ['docs/guide.json']],
  ['split', () => ['split', w('docs/guide.json'), '--level', '2', '-o', w('out/parts')], ['out']],
  ['strings', () => ['strings', 'export', w('docs/guide.json'), '--to', 'nb', '-o', w('out/guide.xlf')], ['out']],
  ['toc', () => ['toc', w('docs/guide.json'), '--write'], ['docs/guide.json']],
  ['upgrade', () => ['upgrade', w('docs/guide.json'), '--write'], ['docs/guide.json']],
];

// A command whose file writes, or names --write or --output, is a writing command and needs a row.
const WRITES = /fs\.(write|mkdir|rename|copyFile|createWriteStream|append|rm|unlink)|\bwrite[A-Z][A-Za-z]*\(|--write|--output/;

const u32be = (n) => [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const PNG = Buffer.from([0x89, ...ascii('PNG\r\n\x1a\n'), ...u32be(13), ...ascii('IHDR'), ...u32be(4), ...u32be(3), 8, 6, 0, 0, 0, 0, 0, 0, 0]);
const GUIDE = {
  title: 'Guide',
  meta: { date: '2026-11-01' },
  blocks: [
    { type: 'heading', level: 1, id: 'guide', text: 'Guide' },
    { type: 'paragraph', id: 'intro', text: 'A short guide to the Harbor.' },
    { type: 'heading', level: 2, id: 'install', text: 'Install' },
    { type: 'paragraph', id: 'run', text: 'Run the installer.' },
    { type: 'image', src: './img/map.png', alt: 'Map' },
    { type: 'paragraph', content: [{ type: 'text', value: 'See the other page', marks: [{ type: 'link', href: './other.json' }] }] },
  ],
};
const OTHER = { title: 'Other', blocks: [{ type: 'paragraph', id: 'back', content: [{ type: 'text', value: 'Back to the guide', marks: [{ type: 'link', href: './guide.json' }] }] }] };
const FILES = {
  'docs/guide.json': JSON.stringify(GUIDE),
  'docs/other.json': JSON.stringify(OTHER),
  'docs/img/map.png': PNG,
  'note.md': '# Note\n\nSome **words** and a [link](https://example.com).\n',
  'install.md': '## Install\n\nRun the new installer.\n',
  'ops.json': JSON.stringify([{ op: 'patch-block', id: 'run', patch: { text: 'Run it.' } }]),
};

/** Every entry under `root`, as a Map from its relative path to a fingerprint: d for a folder, l and the target for a link, f, size and hash for a file. */
function snapshot(root) {
  const seen = new Map();
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const rel = path.relative(root, full).split(path.sep).join('/');
      const stat = fs.lstatSync(full);
      if (stat.isDirectory()) seen.set(rel, 'd'), walk(full);
      else if (stat.isSymbolicLink()) seen.set(rel, `l ${fs.readlinkSync(full)}`);
      else seen.set(rel, `f ${stat.size} ${crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')}`);
    }
  };
  walk(root);
  return seen;
}

/** The paths added, removed or changed between two snapshots. */
const changes = (before, after) => [...new Set([...before.keys(), ...after.keys()])].filter((p) => before.get(p) !== after.get(p)).sort();

/**
 * Runs `run()` in a fresh sealed folder: cwd its work/ (holding FILES, and a git repo when `git`), HOME its home/, TMPDIR its tmp/.
 * Resolves to { status, stderr, changed: the work paths it touched, under `may` or not, outside: every other path touched }.
 */
async function sealed(run, may, { git = false } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pd-sealed-')));
  const saved = { cwd: process.cwd(), env: { ...process.env } };
  try {
    for (const [rel, body] of Object.entries(FILES)) fs.mkdirSync(path.dirname(path.join(root, 'work', rel)), { recursive: true }), fs.writeFileSync(path.join(root, 'work', rel), body);
    for (const dir of ['work/out', 'home', 'tmp']) fs.mkdirSync(path.join(root, dir), { recursive: true });
    const env = { HOME: path.join(root, 'home'), USERPROFILE: path.join(root, 'home'), TMPDIR: path.join(root, 'tmp'), TMP: path.join(root, 'tmp'), TEMP: path.join(root, 'tmp') };
    if (git) assert.equal(spawnSync('git', ['init', '-q'], { cwd: path.join(root, 'work'), env: { ...process.env, ...env } }).status, 0, 'git init');
    const before = snapshot(root);
    Object.assign(process.env, env);
    process.chdir(path.join(root, 'work'));
    const r = { stdout: '', stderr: '' };
    const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true, stdoutIsTTY: false };
    r.status = await run(io);
    process.chdir(saved.cwd);
    const touched = changes(before, snapshot(root));
    const inside = (p) => p.startsWith('work/') && may.some((m) => p === `work/${m}` || p.startsWith(`work/${m}/`));
    return { ...r, changed: touched.filter(inside), outside: touched.filter((p) => !inside(p)) };
  } finally {
    process.chdir(saved.cwd);
    for (const key of Object.keys(process.env)) if (!(key in saved.env)) delete process.env[key];
    Object.assign(process.env, saved.env);
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('every writing command has a row, and every row names a command', async () => {
  const commands = await loadCommands();
  const dir = new URL('./commands/', import.meta.url);
  const writers = [...commands.keys()].filter((name) => WRITES.test(fs.readFileSync(new URL(`${name}.js`, dir), 'utf8')));
  assert.ok(writers.length >= ROWS.length / 2, `only ${writers.length} writing commands found`);
  const rowed = new Set(ROWS.map(([name]) => name));
  assert.deepEqual(writers.filter((name) => !rowed.has(name)), [], 'a writing command with no row in ROWS');
  assert.deepEqual([...rowed].filter((name) => !commands.has(name)), [], 'a row for no command');
});

for (const [name, args, may] of ROWS) {
  test(`${name} touches only ${may.length ? may.join(', ') : 'nothing'}`, async () => {
    let argv;
    const r = await sealed((io) => main((argv = args()), io), may, { git: name === 'hook' });
    assert.ok(r.status === 0 || r.status === 1, `${argv.join(' ')} exited ${r.status}: ${r.stderr}`);
    assert.deepEqual(r.outside, [], `${argv.join(' ')} touched files outside ${may.join(', ') || 'nothing'}`);
    if (may.length) assert.notDeepEqual(r.changed, [], `${argv.join(' ')} wrote nothing, so there was nothing to check: ${r.stderr}`);
  });
}

test('a file left in TMPDIR or written beside the input is named', async () => {
  const r = await sealed(async () => {
    fs.writeFileSync(path.join(os.tmpdir(), 'stray.tmp'), 'left');
    fs.writeFileSync(path.join(os.homedir(), '.cache-file'), 'cached');
    fs.writeFileSync(w('docs/guide-1.png'), PNG);
    fs.writeFileSync(w('out/fine.json'), '{}');
    return 0;
  }, ['out']);
  assert.deepEqual(r.outside, ['home/.cache-file', 'tmp/stray.tmp', 'work/docs/guide-1.png']);
  assert.deepEqual(r.changed, ['work/out/fine.json']);
});
