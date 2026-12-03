import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

// Each test runs the CLI from a temp folder with a .git in it, so the config search stops there.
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

const heading = (id, level, value) => ({ type: 'heading', id, level, content: [{ type: 'text', value }] });
// An h2 then an h4, and e-mail where the team's terms say email.
const MESSY = { blocks: [heading('intro', 2, 'Harbour'), heading('fuel', 4, 'Fuel'), { type: 'paragraph', id: 'p', content: [{ type: 'text', value: 'Send an e-mail to the harbour.' }] }] };
const CLEAN = { blocks: [heading('intro', 2, 'Harbour'), { type: 'paragraph', id: 'p', content: [{ type: 'text', value: 'Send an email to the harbour.' }] }] };

/** A temp git root holding `docs` (file name to doc) and a portable-doc.json whose terms put email for e-mail. */
function repo(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-fix-diff-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { terms: { 'e-mail': 'email' } } }));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  return dir;
}
const text = (dir, name) => fs.readFileSync(path.join(dir, name), 'utf8');

test('lint --fix --dry-run prints the changed heading level and the changed word as diff does, writes nothing and exits 1', async () => {
  const dir = repo({ 'doc.json': MESSY });
  const before = text(dir, 'doc.json');
  const r = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stdout, [
    'doc.json → doc.json (fixed): 0 added, 0 removed, 0 moved, 2 changed',
    '~ heading fuel: level: 4 → 3',
    '~ paragraph p: content: Send an [-e-mail-]{+email+} to the harbour.',
    '',
  ].join('\n'));
  assert.match(r.stderr, /doc\.json: would fix heading-jump at \/blocks\/1/);
  assert.match(r.stderr, /doc\.json: would fix terms at \/blocks\/2/);
  assert.equal(text(dir, 'doc.json'), before);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['.git', 'doc.json', 'portable-doc.json']);
});

test('lint --fix --dry-run --diff=json gives the rows diff --json gives between the doc and its fixed copy', async () => {
  const dir = repo({ 'doc.json': MESSY });
  const dry = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run', '--diff=json']);
  assert.equal(dry.status, 1, dry.stdout + dry.stderr);
  const fixed = await call(dir, ['lint', 'doc.json', '--fix', '-o', 'fixed.json']);
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  const diff = await call(dir, ['diff', 'doc.json', 'fixed.json', '--json']);
  assert.equal(diff.status, 1, diff.stdout + diff.stderr);
  const [got, want] = [JSON.parse(dry.stdout), JSON.parse(diff.stdout)];
  assert.deepEqual({ ...got, from: undefined, to: undefined }, { ...want, from: undefined, to: undefined });
  assert.equal(got.from, 'doc.json');
  assert.equal(got.to, 'doc.json (fixed)');
  assert.equal(got.changes.length, 2);
});

test('a clean doc: lint --fix --dry-run prints nothing and exits 0; check --fix --dry-run too', async () => {
  const dir = repo({ 'doc.json': CLEAN });
  for (const args of [['lint', 'doc.json', '--fix', '--dry-run'], ['check', 'doc.json', '--fix', '--dry-run']]) {
    const r = await call(dir, args);
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', ''], args.join(' '));
  }
});

test('check --fix --dry-run prints the same diff, writes nothing and exits 1; --diff after a real --write run prints it once written', async () => {
  const dir = repo({ 'doc.json': MESSY });
  const before = text(dir, 'doc.json');
  const dry = await call(dir, ['check', 'doc.json', '--fix', '--dry-run']);
  assert.equal(dry.status, 1, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^doc\.json → doc\.json \(fixed\): 0 added, 0 removed, 0 moved, 2 changed\n~ heading fuel: level: 4 → 3\n/);
  assert.equal(text(dir, 'doc.json'), before);

  const lint = await call(dir, ['lint', 'doc.json', '--fix', '--write', '--diff']);
  assert.equal(lint.status, 0, lint.stdout + lint.stderr);
  assert.match(lint.stdout, /^doc\.json → doc\.json \(fixed\): 0 added, 0 removed, 0 moved, 2 changed\n/);
  assert.notEqual(text(dir, 'doc.json'), before);
  const again = await call(dir, ['lint', 'doc.json', '--fix', '--dry-run']);
  assert.deepEqual([again.status, again.stdout], [0, '']);
});

test('--dry-run and --diff go with --fix, and --dry-run never with -o or --write', async () => {
  const dir = repo({ 'doc.json': MESSY });
  for (const [args, words] of [
    [['lint', 'doc.json', '--dry-run'], /--dry-run shows what --fix changes, so it goes with --fix/],
    [['lint', 'doc.json', '--fix', '--dry-run', '--write'], /--dry-run writes nothing/],
    [['lint', 'doc.json', '--fix', '--diff'], /--diff goes with --dry-run, -o or --write/],
    [['lint', 'doc.json', '--fix', '--dry-run', '--diff=html'], /--diff takes =json or no value/],
    [['check', 'doc.json', '--fix', '--dry-run', '--json'], /cannot go with --json/],
  ]) {
    const r = await call(dir, args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, words);
  }
});
