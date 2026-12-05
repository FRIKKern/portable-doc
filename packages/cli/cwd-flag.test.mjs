// SPDX-License-Identifier: Apache-2.0
// -C <dir> and --cwd <dir> run any command as if started in that folder, as git -C does: its files,
// portable-doc.json and outputs resolve from there and its messages name paths from there. A folder
// that is not there is a usage error, and every command's --help lists the flag. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { loadCommands } from './registry.js';

const home = process.cwd();
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cwd-flag-')));
after(() => {
  process.chdir(home);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// Each call runs from `dir` (the repo top) and leaves the process where it was.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  process.chdir(dir);
  try {
    r.status = await main(args, io);
    r.cwd = process.cwd();
  } finally {
    process.chdir(home);
  }
  return r;
}

const text = (value) => [{ type: 'text', value }];
const RUNBOOK = { title: 'Restart', meta: { kind: 'runbook' }, blocks: [{ type: 'heading', level: 2, content: text('Steps') }, { type: 'paragraph', content: text('Stop the pump, then start it.') }] };

/** A repo top with a .git (so the config search stops there) and packages/docs holding its own portable-doc.json. */
function repo() {
  const dir = fs.mkdtempSync(path.join(tmp, 'repo-'));
  const docs = path.join(dir, 'packages', 'docs');
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(docs, 'ops'), { recursive: true });
  fs.writeFileSync(path.join(docs, 'portable-doc.json'), JSON.stringify({ kinds: { runbook: { sections: [{ heading: 'Steps' }, { heading: 'Rollback' }] } } }));
  fs.writeFileSync(path.join(docs, 'ops', 'restart.json'), JSON.stringify(RUNBOOK));
  return dir;
}

test('check -C packages/docs . from the repo top finds packages/docs/portable-doc.json and names paths from there', async () => {
  const dir = repo();
  const r = await call(dir, ['check', '-C', 'packages/docs', '.', '--only', 'structure']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^ops\/restart\.json: structure missing-section at \(root\): the runbook kind needs a "Rollback" section/m);
  assert.doesNotMatch(r.stdout, /packages\/docs/);
  assert.equal(r.cwd, dir, 'the run leaves the process in the folder it started in');
  // --cwd and --cwd= are the same flag; without it the top has no kinds, so --only structure runs nothing.
  for (const flag of [['--cwd', 'packages/docs'], ['--cwd=packages/docs']]) assert.equal((await call(dir, ['check', ...flag, '.', '--only', 'structure'])).stdout, r.stdout);
  assert.equal((await call(dir, ['check', 'packages/docs', '--only', 'structure'])).status, 2);
});

test('render -C sub doc.json -o out.md reads sub/doc.json and writes sub/out.md', async () => {
  const dir = repo();
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'doc.json'), JSON.stringify({ blocks: [{ type: 'paragraph', content: text('Hello from sub.') }] }));
  const r = await call(dir, ['render', '-C', 'sub', 'doc.json', '--format', 'markdown', '-o', 'out.md']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(path.join(dir, 'sub', 'out.md'), 'utf8'), /Hello from sub\./);
  assert.ok(!fs.existsSync(path.join(dir, 'out.md')), 'nothing is written at the top');
});

test('-C with a missing folder, a file or no value is a usage error, exit 2, and the run stays where it was', async () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'file.txt'), 'not a folder');
  for (const [args, words] of [
    [['validate', '-C', 'nowhere', 'a.json'], /-C nowhere: no such folder/],
    [['validate', '--cwd', 'file.txt', 'a.json'], /--cwd file\.txt: is a file, not a folder/],
    [['validate', 'a.json', '-C'], /-C needs a folder/],
  ]) {
    const r = await call(dir, args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, words);
    assert.equal(r.cwd, dir);
  }
  // After -- a -C is a file name, not the flag.
  assert.doesNotMatch((await call(dir, ['validate', '--', '-C'])).stderr, /needs a folder/);
});

test("every command's --help lists -C and --cwd", async () => {
  const names = [...(await loadCommands()).keys()];
  assert.ok(names.length >= 40, names.join(' '));
  const missing = [];
  for (const name of names) {
    const r = await call(home, [name, '--help']);
    if (r.status !== 0 || !/^ {2}-C, --cwd <dir> /m.test(r.stdout)) missing.push(name);
  }
  assert.deepEqual(missing, []);
});
