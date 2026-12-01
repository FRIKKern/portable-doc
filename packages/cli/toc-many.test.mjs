import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { writeToc } from './commands/toc.js';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const headings = (title) => [
  { type: 'heading', level: 1, text: title },
  { type: 'paragraph', text: 'Read this first.' },
  { type: 'heading', level: 2, text: 'Install' },
];

/** A doc whose toc block is in step with its headings. */
function withToc(title) {
  const blocks = headings(title);
  writeToc(blocks);
  return { blocks };
}

async function withFolder(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toc-many-'));
  const stale = withToc('Guide');
  stale.blocks[2].text = 'Setup';
  const files = { stale: path.join(dir, 'guide.json'), fresh: path.join(dir, 'nested', 'intro.json'), bare: path.join(dir, 'notes.json') };
  fs.mkdirSync(path.dirname(files.fresh));
  fs.writeFileSync(files.stale, JSON.stringify(stale));
  fs.writeFileSync(files.fresh, `${JSON.stringify(withToc('Intro'), null, 2)}\n`);
  fs.writeFileSync(files.bare, JSON.stringify({ blocks: headings('Notes') }));
  try {
    await fn(dir, files);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('--check over a folder names only the stale doc and exits 1; --write rewrites only it', () =>
  withFolder(async (dir, files) => {
    const before = { fresh: fs.readFileSync(files.fresh), bare: fs.readFileSync(files.bare) };
    const check = await call(['toc', dir, '--check']);
    assert.equal(check.status, 1, check.stderr);
    assert.equal(check.stderr, `${files.stale}: toc out of date at /blocks/1; run portable-doc toc --write\n`);
    assert.match(check.stdout, /intro\.json: toc up to date/);
    assert.doesNotMatch(check.stdout + check.stderr, /notes\.json/);

    const write = await call(['toc', dir, '--write']);
    assert.equal(write.status, 0, write.stderr);
    assert.match(write.stdout, /guide\.json: wrote the toc at \/blocks\/1/);
    assert.doesNotMatch(write.stdout + write.stderr, /notes\.json/);
    assert.deepEqual(JSON.parse(fs.readFileSync(files.stale, 'utf8')).blocks[1].items[1], { text: 'Setup', level: 2, anchor: 'setup' });
    assert.deepEqual(fs.readFileSync(files.fresh), before.fresh);
    assert.deepEqual(fs.readFileSync(files.bare), before.bare);

    const again = await call(['toc', dir, '--check']);
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(fs.readFileSync(files.bare), before.bare);
  }));

test('a file named on its own beside a folder still gets a toc block', () =>
  withFolder(async (dir, files) => {
    const check = await call(['toc', files.bare, files.fresh, '--check']);
    assert.equal(check.status, 1);
    assert.match(check.stderr, /notes\.json: toc out of date at \/blocks\/1/);
    assert.equal((await call(['toc', files.bare, path.dirname(files.fresh), '--write'])).status, 0);
    assert.equal(JSON.parse(fs.readFileSync(files.bare, 'utf8')).blocks[1].type, 'toc');
  }));

test('printing or -o takes one file, not a folder or many', () =>
  withFolder(async (dir, files) => {
    for (const args of [[dir], [files.stale, files.bare], [dir, '-o', path.join(os.tmpdir(), 'toc-many-out.json')]]) {
      const r = await call(['toc', ...args]);
      assert.equal(r.status, 2, args.join(' '));
      assert.match(r.stderr, /give one file/);
    }
  }));
