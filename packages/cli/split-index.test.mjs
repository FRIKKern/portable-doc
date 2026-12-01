import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const doc = {
  title: 'Guide',
  blocks: [
    { type: 'paragraph', content: [{ type: 'text', value: 'Read this first.' }] },
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Install it' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'About installing.' }] },
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Use it' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'About using.' }] },
  ],
};

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'split-index-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('split --index writes index.json linking each part in order with its heading words; it validates and links --check finds all', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    const out = path.join(dir, 'parts');
    const r = await call(['split', file, '-o', out, '--index']);
    assert.equal(r.status, 0, r.stderr);
    const names = ['00-intro.json', '01-install-it.json', '02-use-it.json', 'index.json'];
    assert.deepEqual(fs.readdirSync(out).sort(), names);
    assert.equal(r.stdout, names.map((n) => `${path.join(out, n)}\n`).join(''));
    const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
    assert.equal(index.title, 'Guide');
    assert.equal(index.blocks[0].type, 'heading');
    const list = index.blocks[1];
    assert.equal(list.type, 'list');
    const links = list.items.map((item) => [item[0].value, item[0].marks[0].href]);
    assert.deepEqual(links, [
      ['Introduction', './00-intro.json'],
      ['Install it', './01-install-it.json'],
      ['Use it', './02-use-it.json'],
    ]);
    const v = await call(['validate', path.join(out, 'index.json')]);
    assert.equal(v.status, 0, `${v.stdout}${v.stderr}`);
    const l = await call(['links', '--check', out]);
    assert.equal(l.status, 0, `${l.stdout}${l.stderr}`);
  }));

test('split --index exits 2 and writes nothing when index.json is already there, unless --force', () =>
  inTmp(async (dir) => {
    const out = path.join(dir, 'parts');
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, 'index.json'), 'kept');
    const r = await call(['split', '-o', out, '--index'], JSON.stringify(doc));
    assert.equal(r.status, 2);
    assert.match(r.stderr, /index\.json: already there/);
    assert.deepEqual(fs.readdirSync(out), ['index.json']);
    assert.equal(fs.readFileSync(path.join(out, 'index.json'), 'utf8'), 'kept');
    const forced = await call(['split', '-o', out, '--index', '--force'], JSON.stringify(doc));
    assert.equal(forced.status, 0, forced.stderr);
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8')).title, 'Guide');
  }));

test('split without --index writes no index.json', () =>
  inTmp(async (dir) => {
    const out = path.join(dir, 'parts');
    assert.equal((await call(['split', '-o', out], JSON.stringify(doc))).status, 0);
    assert.ok(!fs.existsSync(path.join(out, 'index.json')));
  }));
