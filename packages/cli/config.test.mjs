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

const site = 'https://a.example';
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const notes = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: site, marks: [{ type: 'link', href: site }] }] }, { type: 'paragraph', content: [{ type: 'text', value: words(30) }] }] };
const broken = { blocks: [{ type: 'nope' }] };

/** A temp git root holding `files` (name to JSON value) and, when given, a portable-doc.json. */
function repo(files, config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'config-'));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
  if (config !== undefined) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return dir;
}

const docs = { 'content/notes.json': notes, 'content/drafts/broken.json': broken };
const config = { lint: { ignore: ['bare-url'] }, exclude: ['content/drafts/**'] };

test('without a portable-doc.json, lint and check see every rule and every file', async () => {
  const dir = repo(docs);
  const check = await call(dir, ['check', 'content']);
  assert.equal(check.status, 1, check.stdout + check.stderr);
  assert.match(check.stdout, /drafts\/broken\.json: validate /);
  assert.match(check.stdout, /notes\.json: lint bare-url /);
  assert.equal((await call(dir, ['lint', 'content/notes.json'])).status, 1);
});

test('lint.ignore and exclude in portable-doc.json change lint, check and validate', async () => {
  const dir = repo(docs, config);
  const check = await call(dir, ['check', 'content']);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.doesNotMatch(check.stdout, /broken|bare-url/);
  const lint = await call(dir, ['lint', 'content']);
  assert.equal(lint.status, 0, lint.stdout + lint.stderr);
  const validate = await call(dir, ['validate', 'content']);
  assert.equal(validate.status, 0, validate.stdout + validate.stderr);
  assert.equal(validate.stdout, `${path.join('content', 'notes.json')}: ok\n`);
  // From a folder under the root, the same file is found.
  const below = await call(path.join(dir, 'content'), ['check', '.']);
  assert.equal(below.status, 0, below.stdout + below.stderr);
});

test('a flag wins over portable-doc.json, and --no-config leaves it out', async () => {
  const dir = repo(docs, { ...config, lint: { ignore: ['bare-url'], maxWords: 20 } });
  const rules = (r) => [...r.stdout.matchAll(/: (?:lint )?([a-z-]+) at /g)].map((m) => m[1]);
  assert.deepEqual(rules(await call(dir, ['lint', 'content'])), ['long-paragraph']);
  assert.deepEqual(rules(await call(dir, ['lint', 'content', '--only', 'bare-url'])), ['bare-url']);
  assert.deepEqual(rules(await call(dir, ['lint', 'content', '--max-words', '50'])), []);
  assert.deepEqual(rules(await call(dir, ['check', 'content', '--ignore', 'long-paragraph'])), ['bare-url']);
  const all = await call(dir, ['check', 'content', '--no-config']);
  assert.equal(all.status, 1);
  assert.match(all.stdout, /broken\.json: validate /);
  assert.equal((await call(dir, ['validate', 'content', '--no-config'])).status, 1);
});

test('an unknown key or rule, or a wrong value, in portable-doc.json exits 2 naming the file and key', async () => {
  for (const [bad, said] of [
    [{ lint: { ignor: [] } }, /portable-doc\.json: unknown key "lint\.ignor"/],
    [{ skip: ['drafts'] }, /portable-doc\.json: unknown key "skip"/],
    [{ lint: { only: ['nope'] } }, /portable-doc\.json: unknown rule "nope" in lint\.only/],
    [{ lint: { maxWords: 5 } }, /portable-doc\.json: "lint\.maxWords" must be a whole number from 20/],
    [{ exclude: 'drafts/**' }, /portable-doc\.json: "exclude" must be a list of globs/],
  ]) {
    const dir = repo(docs, bad);
    for (const command of ['lint', 'check', 'validate']) {
      const r = await call(dir, [command, 'content']);
      assert.equal(r.status, 2, `${command} ${JSON.stringify(bad)}`);
      assert.match(r.stderr, said);
    }
    assert.equal((await call(dir, ['validate', 'content', '--no-config'])).status, 1);
  }
});

test('a portable-doc.json above the git root is not read', async () => {
  const outer = repo({}, { lint: { ignor: [] } });
  const inner = path.join(outer, 'inner');
  fs.mkdirSync(path.join(inner, '.git'), { recursive: true });
  fs.writeFileSync(path.join(inner, 'notes.json'), JSON.stringify(notes));
  assert.equal((await call(inner, ['lint', 'notes.json'])).status, 1);
});

test('a folder walk leaves portable-doc.json out, as a config and not a doc', async () => {
  const dir = repo({ 'notes.json': notes }, { lint: { ignore: ['bare-url'] } });
  const runs = [['validate', '.'], ['check', '.'], ['lint', '.'], ['validate', '.', '--no-config']];
  for (const args of runs) {
    const r = await call(dir, args);
    assert.equal(r.status, 0, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    assert.doesNotMatch(r.stdout + r.stderr, /portable-doc\.json/, args.join(' '));
  }
  assert.equal((await call(dir, ['validate', '.'])).stdout, 'notes.json: ok\n');
});
