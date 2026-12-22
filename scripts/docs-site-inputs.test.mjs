// SITE_INPUTS (docs-site-due.mjs) is what decides whether the site is built again, so it is held to what a build
// really reads: a site build runs in a child that records every file it and its own children read or import
// (lib/repo-reads.mjs), and esbuild names the files of the playground's bundle. A file of this repository outside
// the list fails, and so does an entry that nothing reads.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SITE_INPUTS, pathspecs } from './docs-site-due.mjs';

const root = fs.realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'portable-doc-site-inputs-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// npm and Actions read these three, not the build itself.
const READ_ELSEWHERE = ['package.json', 'package-lock.json', '.github/workflows/docs-site.yml'];

/** The repository's files (new ones included, ignored ones not) that `specs` match, all of them without any. */
function files(specs = []) {
  const run = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...specs], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.equal(run.status, 0, run.stderr);
  return new Set(run.stdout.split('\0').filter(Boolean));
}

/** Every file of this repository a whole site build reads, as sorted / paths. */
function readByTheBuild() {
  const log = path.join(tmp, 'reads.txt');
  const at = (file) => JSON.stringify(pathToFileURL(path.join(root, file)).href);
  const script = `import fs from 'node:fs';
import { generateDocsSite } from ${at('scripts/generate-docs-site.mjs')};
import { playgroundInputs } from ${at('scripts/playground/build.mjs')};
generateDocsSite(process.env.SITE_OUT, { bundle: false });
fs.appendFileSync(process.env.REPO_READS, playgroundInputs().map((file) => \`\${file}\\n\`).join(''));`;
  const options = [process.env.NODE_OPTIONS ?? '', `--import=${pathToFileURL(path.join(root, 'scripts/lib/repo-reads.mjs')).href}`].join(' ').trim();
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: root, encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: options, REPO_READS: log, SITE_OUT: path.join(tmp, 'site') } });
  assert.equal(run.status, 0, run.stderr);
  const known = files();
  const real = (file) => { try { return fs.realpathSync(file); } catch { return file; } };
  const read = new Set(fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((file) => path.relative(root, real(file)).split(path.sep).join('/')));
  // A folder is read when it is copied whole (cpSync): all its files are.
  const folders = [...read].filter((name) => name && !name.startsWith('..') && !known.has(name)).map((name) => `${name}/`);
  return [...known].filter((file) => read.has(file) || folders.some((folder) => file.startsWith(folder))).sort();
}

test('every file a site build reads is in SITE_INPUTS, and every entry is read', { timeout: 180_000 }, () => {
  const read = readByTheBuild();
  // One file from each way the build reads: itself, the bundle, a format file the bundle takes by folder, a child it starts, a folder it copies, the spec.
  for (const file of ['scripts/generate-docs-site.mjs', 'scripts/playground/main.jsx', 'packages/text/index.js', 'packages/mcp/README.md', 'docs/recipes/confluence/docs/berths/north.json', 'SPEC.md', 'spec/blocks.schema.json']) assert.ok(read.includes(file), `the recording missed ${file}`);
  assert.ok(read.length > 300, `the recording holds only ${read.length} files`);
  const listed = files(pathspecs());
  assert.deepEqual(read.filter((file) => !listed.has(file)), [], 'the site is built from these, and a change to them would not build it again: add them to SITE_INPUTS');
  for (const input of SITE_INPUTS) {
    const matched = files([`:(glob)${input}`]);
    assert.ok(matched.size > 0, `SITE_INPUTS: ${input} matches no file`);
    if (!READ_ELSEWHERE.includes(input)) assert.ok(read.some((file) => matched.has(file)), `SITE_INPUTS: the build reads nothing under ${input}`);
  }
});
