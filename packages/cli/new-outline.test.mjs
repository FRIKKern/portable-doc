import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const plain = (content) => content.map((n) => n.value).join('');

function withTemp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-new-outline-'));
  return Promise.resolve(fn(dir)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

const PLAN = ['Release plan', 'Goals', '  Speed', '\tSafety', 'Scope', '  - the CLI', '  * the MCP server', 'Risks', ''].join('\n');

const shape = (doc) => doc.blocks.map((b) => (b.type === 'heading' ? `h${b.level} ${plain(b.content)}` : b.type === 'list' ? `list ${b.items.map(plain).join(', ')}` : `p ${plain(b.content)}`));

test('new --outline writes the title, headings at their depths, one list under its heading and empty paragraphs elsewhere', () =>
  withTemp(async (dir) => {
    const from = path.join(dir, 'plan.txt');
    const out = path.join(dir, 'plan.json');
    fs.writeFileSync(from, PLAN);
    const r = await call(['new', out, '--outline', from]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(doc.title, 'Release plan');
    assert.deepEqual(shape(doc), ['h2 Goals', 'p ', 'h3 Speed', 'p ', 'h3 Safety', 'p ', 'h2 Scope', 'list the CLI, the MCP server', 'h2 Risks', 'p ']);
    assert.ok(validate(doc).ok);
    assert.ok(doc.blocks.every((b) => b.id === undefined));
    const again = await call(['new', out, '--outline', from]);
    assert.equal(again.status, 2);
    assert.match(again.stderr, /already exists/);
  }));

test('new --outline --title keeps the first line as a heading; --level sets the first level', async () => {
  const r = await call(['new', '--outline', '-', '--title', 'Plan', '--level', '1'], 'Goals\n  Speed\n');
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.title, 'Plan');
  assert.deepEqual(shape(doc), ['h1 Goals', 'p ', 'h2 Speed', 'p ']);
});

test('new --outline --hints writes a bracketed hint where each empty paragraph would go', async () => {
  const r = await call(['new', '--outline', '-', '--hints'], PLAN);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(shape(doc).filter((s) => s.startsWith('p ')), ['p [Write about Goals]', 'p [Write about Speed]', 'p [Write about Safety]', 'p [Write about Risks]']);
  assert.ok(validate(doc).ok);
});

test('new --outline --ids gives each heading a slug id, a repeat numbered', async () => {
  const r = await call(['new', '--outline', '-', '--ids'], 'Plan\nOpen questions\n  Next steps\nNext steps\n');
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map((b) => b.id), ['open-questions', 'next-steps', 'next-steps-2']);
  assert.ok(doc.blocks.filter((b) => b.type !== 'heading').every((b) => b.id === undefined));
});

test('new --outline keeps a two-level jump and notes it as heading-jump', async () => {
  const r = await call(['new', '--outline', '-'], 'Plan\nGoals\n    Deep\n');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '<stdin>: line 3: h2 is followed by h4; make it h3 (heading-jump)\n');
  assert.deepEqual(shape(JSON.parse(r.stdout)), ['h2 Goals', 'p ', 'h4 Deep', 'p ']);
});

test('new --outline refuses 5,001 lines, an empty outline, a list item as the title and an indent past h6', async () => {
  const long = await call(['new', '--outline', '-'], Array.from({ length: 5001 }, (_, i) => `Line ${i}`).join('\n'));
  assert.equal(long.status, 2);
  assert.match(long.stderr, /<stdin>: has 5001 lines; an outline may have at most 5,000/);
  assert.equal(long.stdout, '');
  const empty = await call(['new', '--outline', '-'], '\n  \n');
  assert.equal(empty.status, 2);
  assert.match(empty.stderr, /is empty/);
  const item = await call(['new', '--outline', '-'], '- one\n');
  assert.equal(item.status, 2);
  assert.match(item.stderr, /line 1: the first line is the doc's title/);
  const deep = await call(['new', '--outline', '-'], 'Plan\nA\n  B\n    C\n      D\n        E\n          F\n');
  assert.equal(deep.status, 2);
  assert.match(deep.stderr, /line 7: indented to h7/);
});

test('new --outline refuses an outline over 1 MB and a missing file', () =>
  withTemp(async (dir) => {
    const big = path.join(dir, 'big.txt');
    fs.writeFileSync(big, `Plan\n${'x'.repeat(1024 * 1024)}\n`);
    const r = await call(['new', '--outline', big]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /is over 1 MB/);
    const gone = await call(['new', '--outline', path.join(dir, 'gone.txt')]);
    assert.equal(gone.status, 2);
    assert.match(gone.stderr, /cannot read: no such file/);
  }));

test('--level, --hints and --ids need --outline; --outline goes with no other source', async () => {
  for (const flag of ['--hints', '--ids']) {
    const r = await call(['new', flag]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, new RegExp(`${flag} is for --outline`));
  }
  const both = await call(['new', '--outline', '-', '--from', 'a.json'], 'Plan\n');
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--outline takes only/);
  const level = await call(['new', '--outline', '-', '--level', '7'], 'Plan\n');
  assert.equal(level.status, 2);
  assert.match(level.stderr, /--level takes a whole number from 1 to 6, not "7"/);
});
