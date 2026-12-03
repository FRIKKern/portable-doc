import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const bare = (site) => ({ type: 'paragraph', content: [{ type: 'text', value: site, marks: [{ type: 'link', href: site }] }] });
const plain = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });

/** A temp root with docs/ holding `docs` (file name to doc, pretty-printed) and `put` to rewrite one. */
function repo(docs) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-baseline-'));
  const dir = path.join(root, 'docs');
  fs.mkdirSync(dir);
  const put = (name, doc) => fs.writeFileSync(path.join(dir, name), JSON.stringify(doc, null, 2));
  for (const [name, doc] of Object.entries(docs)) put(name, doc);
  return { root, dir, put, base: path.join(root, 'baseline.json') };
}

const problemLines = (r) => r.stdout.split('\n').filter((l) => / at \/\S*: /.test(l));

test('a baseline hides the problems it records, fails only on new ones, holds while blocks move, and --prune-baseline drops the fixed', async () => {
  const { dir, put, base } = repo({
    'a.json': { blocks: [bare('https://a.example'), plain('Fine words.'), bare('https://b.example')] },
    'b.json': { blocks: [bare('https://c.example')] },
  });
  const wrote = await call(['check', dir, '--no-config', '--write-baseline', base]);
  assert.equal(wrote.status, 0, wrote.stdout + wrote.stderr);
  assert.match(wrote.stderr, /baseline\.json: wrote 3 problems to the baseline/);
  const entries = JSON.parse(fs.readFileSync(base, 'utf8'));
  assert.equal(entries.length, 3);
  for (const e of entries) assert.deepEqual(Object.keys(e), ['file', 'check', 'rule', 'path', 'fingerprint']);
  assert.deepEqual(entries.map((e) => [e.file, e.rule, e.path]), [['docs/a.json', 'bare-url', '/blocks/0'], ['docs/a.json', 'bare-url', '/blocks/2'], ['docs/b.json', 'bare-url', '/blocks/0']]);

  const clean = await call(['check', dir, '--no-config', '--baseline', base]);
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  assert.deepEqual(problemLines(clean), []);
  assert.match(clean.stdout, /^lint: 0 problems\nlinks: 0 problems\nbaseline: 3 hidden, 0 fixed\n$/m);

  // A new problem fails, alone.
  put('c.json', { blocks: [bare('https://d.example')] });
  const fresh = await call(['check', dir, '--no-config', '--baseline', base]);
  assert.equal(fresh.status, 1, fresh.stdout + fresh.stderr);
  assert.equal(problemLines(fresh).length, 1, fresh.stdout);
  assert.match(problemLines(fresh)[0], /c\.json: lint bare-url at \/blocks\/0: /);
  assert.match(fresh.stdout, /^baseline: 3 hidden, 0 fixed$/m);

  // Blocks put above a problem move it down the file and to a new index; it stays hidden.
  put('a.json', { blocks: [plain('New intro.'), plain('More intro.'), bare('https://a.example'), plain('Fine words.'), bare('https://b.example')] });
  const moved = await call(['check', dir, '--no-config', '--baseline', base, '--json']);
  assert.equal(moved.status, 1, moved.stdout + moved.stderr);
  const json = JSON.parse(moved.stdout);
  assert.equal(json.baselined, 3);
  assert.deepEqual(json.problems.map((p) => [path.basename(p.file), p.path]), [['c.json', '/blocks/0']]);
  assert.deepEqual(json.fixed, []);

  // Fixing one names it as fixed; --prune-baseline drops its entry.
  put('b.json', { blocks: [plain('Fixed now.')] });
  const fixed = await call(['check', dir, '--no-config', '--baseline', base]);
  assert.equal(fixed.status, 1);
  assert.match(fixed.stdout, /^docs\/b\.json: fixed lint bare-url at \/blocks\/0, in the baseline$/m);
  assert.match(fixed.stdout, /^baseline: 2 hidden, 1 fixed$/m);
  assert.equal(JSON.parse(fs.readFileSync(base, 'utf8')).length, 3, 'without --prune-baseline the file stays');
  const pruned = await call(['check', dir, '--no-config', '--baseline', base, '--prune-baseline']);
  assert.match(pruned.stdout, /^baseline: 2 hidden, 1 fixed and pruned$/m);
  assert.deepEqual(JSON.parse(fs.readFileSync(base, 'utf8')).map((e) => e.file), ['docs/a.json', 'docs/a.json']);
  const after = await call(['check', dir, '--no-config', '--baseline', base]);
  assert.match(after.stdout, /^baseline: 2 hidden, 0 fixed$/m);
});

test('a block with an id keeps its problem hidden when its text changes; one without an id counts as new', async () => {
  const { dir, put, base } = repo({ 'a.json': { blocks: [{ ...bare('https://a.example'), id: 'intro' }, bare('https://b.example')] } });
  assert.equal((await call(['check', dir, '--no-config', '--write-baseline', base])).status, 0);
  put('a.json', { blocks: [{ ...bare('https://a2.example'), id: 'intro' }, bare('https://b2.example')] });
  const r = await call(['check', dir, '--no-config', '--baseline', base]);
  assert.equal(r.status, 1);
  assert.deepEqual(problemLines(r).map((l) => l.split(' at ')[1].split(':')[0]), ['/blocks/1']);
  assert.match(r.stdout, /^baseline: 1 hidden, 1 fixed$/m);
});

test("portable-doc.json's baseline gives the file with no flag; --gitlab lists only new problems and says the count on stderr", async () => {
  const { root, dir, base } = repo({ 'a.json': { blocks: [bare('https://a.example')] } });
  assert.equal((await call(['check', dir, '--no-config', '--write-baseline', base])).status, 0);
  fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify({ baseline: 'baseline.json' }));
  const was = process.cwd();
  process.chdir(root);
  try {
    const r = await call(['check', 'docs']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^baseline: 1 hidden, 0 fixed$/m);
    const gl = await call(['check', 'docs', '--gitlab']);
    assert.equal(gl.status, 0);
    assert.deepEqual(JSON.parse(gl.stdout), []);
    assert.equal(gl.stderr, 'baseline: 1 hidden, 0 fixed\n');
    const off = await call(['check', 'docs', '--no-config']);
    assert.equal(off.status, 1);
    fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify({ baseline: 3 }));
    const bad = await call(['check', 'docs']);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /"baseline" must be the path/);
  } finally {
    process.chdir(was);
  }
});

test('the baseline file is not checked as a doc, and a wrong mix of flags or a missing baseline exits 2', async () => {
  const { dir } = repo({ 'a.json': { blocks: [bare('https://a.example')] } });
  const inside = path.join(dir, 'baseline.json');
  assert.equal((await call(['check', dir, '--no-config', '--write-baseline', inside])).status, 0);
  const r = await call(['check', dir, '--no-config', '--baseline', inside]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^validate: 0 problems$/m);
  for (const args of [['--baseline', inside, '--write-baseline', inside], ['--prune-baseline'], ['--write-baseline', inside, '--prune-baseline']]) {
    const u = await call(['check', dir, '--no-config', ...args]);
    assert.equal(u.status, 2, args.join(' '));
    assert.equal(u.stdout, '', args.join(' '));
  }
  const gone = await call(['check', dir, '--no-config', '--baseline', path.join(dir, 'nope.json')]);
  assert.equal(gone.status, 2);
  assert.match(gone.stderr, /nope\.json: cannot be read as a baseline \(no such file; write one with check --write-baseline\)/);
});
