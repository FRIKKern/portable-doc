import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

// Each run is from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
// An h2 then an h4 (heading-jump) and e-mail where the team writes email (terms).
const doc = { blocks: [heading(2, 'Harbour'), heading(4, 'Fuel'), { type: 'paragraph', content: [{ type: 'text', value: 'Send an e-mail to the harbour.' }] }] };
const LISTING = [
  'doc.json → doc.json fixed: 0 added, 0 removed, 0 moved, 2 changed',
  '~ heading at [1]: level: 4 → 3',
  '~ paragraph at [2]: content: Send an [-e-mail-]{+email+} to the harbour.',
  '',
].join('\n');

/** A temp git root holding doc.json, clean.json and a portable-doc.json with the team's terms. */
function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-fix-diff-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  fs.writeFileSync(path.join(dir, 'clean.json'), JSON.stringify({ blocks: [heading(2, 'Harbour')] }));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { terms: { 'e-mail': 'email' } } }));
  return dir;
}
const text = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');

test('lint --fix --dry-run prints the changed heading level and the changed word as diff does, writes nothing and exits 1', async () => {
  const dir = repo();
  const r = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, LISTING);
  assert.equal(r.stderr, '');
  assert.equal(text(dir, 'doc.json'), JSON.stringify(doc));
});

test('lint --fix --dry-run --diff=json gives the rows diff --json gives between the doc and its fixed copy', async () => {
  const dir = repo();
  const dry = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run', '--diff=json']);
  assert.equal(dry.status, 1, dry.stderr);
  assert.equal(text(dir, 'doc.json'), JSON.stringify(doc));
  assert.equal((await call(dir, ['lint', 'doc.json', '--fix', '-o', 'fixed.json'])).status, 0);
  const real = await call(dir, ['diff', 'doc.json', 'fixed.json', '--json']);
  assert.equal(real.status, 1, real.stderr);
  const [got, want] = [JSON.parse(dry.stdout), JSON.parse(real.stdout)];
  assert.deepEqual({ ...got, to: null }, { ...want, to: null });
  assert.equal(got.summary.changed, 2);
});

test('a clean doc exits 0 and prints nothing; in a folder only the doc that would change is listed', async () => {
  const dir = repo();
  assert.deepEqual(await call(dir, ['lint', 'clean.json', '--fix', '--dry-run']), { stdout: '', stderr: '', status: 0 });
  const all = await call(dir, ['lint', '.', '--fix', '--dry-run']);
  assert.equal(all.status, 1, all.stderr);
  assert.equal(all.stdout, LISTING);
});

test('check --fix --dry-run prints the same listing, writes nothing and exits 1', async () => {
  const dir = repo();
  const r = await call(dir, ['check', '.', '--fix', '--dry-run']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, LISTING);
  assert.equal(text(dir, 'doc.json'), JSON.stringify(doc));
  const json = await call(dir, ['check', '.', '--fix', '--dry-run', '--diff=json']);
  assert.deepEqual(JSON.parse(json.stdout).map((d) => d.from), ['doc.json']);
});

test('lint --fix --write --diff writes the fixed doc, then prints the listing; --diff alone and --dry-run alone are usage errors', async () => {
  const dir = repo();
  const r = await call(dir, ['lint', 'doc.json', '--fix', '--write', '--diff']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, LISTING);
  assert.equal(JSON.parse(text(dir, 'doc.json')).blocks[1].level, 3);
  assert.equal((await call(dir, ['lint', 'clean.json', '--fix', '--diff'])).status, 2);
  assert.equal((await call(dir, ['lint', 'clean.json', '--dry-run'])).status, 2);
  assert.equal((await call(dir, ['check', '.', '--diff'])).status, 2);
});
