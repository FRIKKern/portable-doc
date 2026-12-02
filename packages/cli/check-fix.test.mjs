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

const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const ALT = 'lint image-alt at /blocks/0: the image has no alt text; say what it shows in alt';

/** A temp folder holding `docs`, a map from file name to the file's text. */
function folder(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-fix-'));
  for (const [name, text] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
}

test('check --fix upgrades and lint-fixes a doc in place, leaves the image without alt, and exits 1 on what is left; a second run changes nothing', async () => {
  // An old field name (a heading's text) and an h1 -> h3 jump in one doc; an image without alt in the other.
  const dir = folder({
    'a-old.json': JSON.stringify({ blocks: [{ type: 'heading', level: 1, text: 'Harbour notes' }, heading(3, 'Fuel')] }),
    'b-alt.json': JSON.stringify({ blocks: [{ type: 'image', src: 'https://example.com/harbour.png' }] }),
  });
  const a = path.join(dir, 'a-old.json');
  const b = path.join(dir, 'b-alt.json');
  const altText = fs.readFileSync(b, 'utf8');

  const r = await call(['check', dir, '--fix']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.stderr, '');
  const lines = r.stdout.trimEnd().split('\n');
  assert.deepEqual(lines.filter((l) => l.includes(': fixed ')), [`${a}: fixed 2 (upgrade 1, lint 1)`]);
  assert.deepEqual(lines.filter((l) => l.startsWith(dir) && !l.includes(': fixed ')), [`${b}: ${ALT}`]);
  assert.deepEqual(lines.slice(-3), ['validate: 0 problems', 'lint: 1 problem', 'links: 0 problems']);
  const fixed = JSON.parse(fs.readFileSync(a, 'utf8'));
  assert.equal(Object.hasOwn(fixed.blocks[0], 'text'), false);
  assert.ok(Object.hasOwn(fixed.blocks[0], 'content'));
  assert.deepEqual(fixed.blocks[1], heading(2, 'Fuel'));
  assert.equal(fs.readFileSync(b, 'utf8'), altText);

  const fixedText = fs.readFileSync(a, 'utf8');
  const again = await call(['check', dir, '--fix']);
  assert.equal(again.status, 1, again.stdout + again.stderr);
  assert.equal(again.stdout, `${b}: ${ALT}\nvalidate: 0 problems\nlint: 1 problem\nlinks: 0 problems\n`);
  assert.equal(fs.readFileSync(a, 'utf8'), fixedText);
  assert.equal(fs.readFileSync(b, 'utf8'), altText);
  fs.rmSync(dir, { recursive: true });
});

test('check --fix leaves a doc with a repeated key as it is, names it, and still lists its heading jump', async () => {
  const text = '{"blocks":[{"type":"heading","level":1,"content":[{"type":"text","value":"Moorings"}]},{"type":"heading","level":3,"level":3,"content":[{"type":"text","value":"Fees"}]}]}';
  const dir = folder({ 'twice.json': text });
  const file = path.join(dir, 'twice.json');
  const r = await call(['check', dir, '--fix', '--skip', 'validate,links']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(r.stderr.startsWith(`${file}: not fixed, left as it is, as a rewrite would change a value at line 1, column `), r.stderr);
  assert.ok(r.stderr.includes('the key "level" appears twice in one object'), r.stderr);
  assert.ok(!r.stdout.includes(': fixed '), r.stdout);
  assert.match(r.stdout, /lint heading-jump at \/blocks\/1: /);
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  fs.rmSync(dir, { recursive: true });
});

test('check --fix --json keeps stdout a JSON list of what is left and names the fixed file on stderr', async () => {
  const dir = folder({ 'jump.json': JSON.stringify({ blocks: [heading(1, 'Harbour'), heading(3, 'Tides'), { type: 'paragraph', content: [] }] }) });
  const file = path.join(dir, 'jump.json');
  const r = await call(['check', dir, '--fix', '--json']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), []);
  assert.equal(r.stderr, `${file}: fixed 2 (upgrade 0, lint 2)\n`);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).blocks, [heading(1, 'Harbour'), heading(2, 'Tides')]);
  fs.rmSync(dir, { recursive: true });
});

test('check --fix with --github still annotates what is left', async () => {
  const dir = folder({ 'b-alt.json': JSON.stringify({ blocks: [heading(1, 'Harbour'), heading(3, 'Tides'), { type: 'image', src: 'https://example.com/harbour.png' }] }) });
  const r = await call(['check', dir, '--fix', '--github']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /: fixed 1 \(upgrade 0, lint 1\)\n/);
  assert.match(r.stdout, /^::warning file=.*b-alt\.json,title=lint image-alt::\/blocks\/2: the image has no alt text/m);
  assert.ok(!r.stdout.includes('heading-jump'), r.stdout);
  fs.rmSync(dir, { recursive: true });
});

test('check --fix --skip links leaves a dead #instal link as written', async () => {
  const linked = { type: 'paragraph', content: [{ type: 'text', value: 'the install steps', marks: [{ type: 'link', href: '#instal' }] }] };
  const dir = folder({ 'guide.json': JSON.stringify({ blocks: [heading(1, 'Install'), linked] }) });
  const file = path.join(dir, 'guide.json');
  const r = await call(['check', dir, '--fix', '--skip', 'links']);
  assert.ok(r.status < 2, r.stdout + r.stderr);
  assert.ok(!r.stdout.includes('#install'), r.stdout);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).blocks[1].content[0].marks[0].href, '#instal');
  fs.rmSync(dir, { recursive: true });
});
