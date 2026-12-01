import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const site = 'https://a.example';
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const doc = {
  blocks: [
    { type: 'paragraph', content: [{ type: 'text', value: site, marks: [{ type: 'link', href: site }] }] },
    { type: 'paragraph', content: [{ type: 'text', value: words(30) }] },
  ],
};

/** A temp folder holding `docs`, a map from file name to the doc. */
function folder(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-ignore-'));
  for (const [name, d] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(d));
  return dir;
}

const lintRules = (r) => r.stdout.split('\n').filter((l) => l.includes(': lint ')).map((l) => l.split(': lint ')[1].split(' ')[0]);

test('check --ignore leaves a lint rule out and --max-words sets long-paragraph, as lint takes them', async () => {
  const dir = folder({ 'notes.json': doc });
  const plain = await call(['check', dir]);
  assert.equal(plain.status, 1, plain.stdout + plain.stderr);
  assert.deepEqual(lintRules(plain), ['bare-url']);

  const quiet = await call(['check', dir, '--ignore', 'bare-url']);
  assert.equal(quiet.status, 0, quiet.stdout + quiet.stderr);
  assert.match(quiet.stdout, /^lint: 0 problems$/m);

  const tight = await call(['check', dir, '--ignore=bare-url', '--max-words', '20']);
  assert.equal(tight.status, 1, tight.stdout + tight.stderr);
  assert.deepEqual(lintRules(tight), ['long-paragraph']);
  assert.match(tight.stdout, /lint long-paragraph at \/blocks\/1: the paragraph has 30 words, more than 20; split it/);
});

test('check --ignore with an unknown rule, --max-words under 20, or either with --skip lint is a usage error', async () => {
  const dir = folder({ 'notes.json': doc });
  const unknown = await call(['check', dir, '--ignore', 'nope']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown rule "?nope"? in --ignore; the rules: heading-jump, .*bare-url/);
  const few = await call(['check', dir, '--max-words', '5']);
  assert.equal(few.status, 2);
  assert.match(few.stderr, /--max-words takes a whole number from 20/);
  for (const args of [['--ignore', 'x', '--skip', 'lint'], ['--ignore', 'bare-url', '--skip', 'lint'], ['--max-words', '250', '--skip', 'lint']]) {
    const r = await call(['check', dir, ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
  }
});

test('check --fix --ignore heading-jump leaves the jump in the file', async () => {
  const dir = folder({ 'jump.json': { blocks: [heading(1, 'Harbour'), heading(3, 'Fuel')] } });
  const file = path.join(dir, 'jump.json');
  const before = fs.readFileSync(file, 'utf8');
  const r = await call(['check', dir, '--fix', '--ignore', 'heading-jump']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /: fixed /);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});
