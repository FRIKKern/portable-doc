// merge points links between its inputs inside the merged doc: b.json#setup becomes #setup.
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

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-links-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const heading = (value, id) => ({ type: 'heading', level: 2, ...(id ? { id } : {}), content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const hrefs = (doc) => doc.blocks.filter((b) => b.type === 'paragraph').map((b) => b.content[0].marks[0].href);

test('split into two parts that link each other, merged back elsewhere: links --check finds nothing missing', () =>
  inTmp(async (dir) => {
    const guide = path.join(dir, 'guide.json');
    const parts = path.join(dir, 'parts');
    const out = path.join(dir, 'out', 'guide.json');
    const blocks = [heading('Intro'), linked('./02-setup.json#setup'), linked('./02-setup.json'), heading('Setup', 'setup'), linked('./01-intro.json'), linked('https://example.com/a')];
    fs.writeFileSync(guide, JSON.stringify({ title: 'Guide', blocks }));
    const s = await call(['split', guide, '-o', parts]);
    assert.equal(s.status, 0, s.stderr);
    assert.deepEqual(fs.readdirSync(parts).sort(), ['01-intro.json', '02-setup.json']);
    fs.mkdirSync(path.dirname(out));
    const r = await call(['merge', parts, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    const merged = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.deepEqual(hrefs(merged), ['#setup', '#setup', '#intro', 'https://example.com/a']);
    assert.equal(r.stderr.split('\n').filter((l) => l.includes(': link ')).length, 3, r.stderr);
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
    assert.match(c.stdout, / 0 missing;/);
  }));

test('a link to b.json#intro where merge renamed intro to intro-2 becomes #intro-2, and b\'s own #intro too', () =>
  inTmp(async (dir) => {
    const [fa, fb] = ['a.json', 'b.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify({ blocks: [heading('Start', 'intro'), linked('./b.json#intro'), linked('#intro')] }));
    fs.writeFileSync(fb, JSON.stringify({ blocks: [heading('Use it', 'intro'), linked('#intro')] }));
    const r = await call(['merge', fa, fb]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(hrefs(JSON.parse(r.stdout)), ['#intro-2', '#intro', '#intro-2']);
    assert.equal(r.stderr, `${fb}: /blocks/0: id intro -> intro-2\n${fa}: /blocks/1: link ./b.json#intro -> #intro-2\n${fb}: /blocks/1: link #intro -> #intro-2\n`);
  }));

test('--keep-links leaves b.json#setup as it was, with no link line', () =>
  inTmp(async (dir) => {
    const [fa, fb] = ['a.json', 'b.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify({ blocks: [linked('./b.json#setup')] }));
    fs.writeFileSync(fb, JSON.stringify({ blocks: [heading('Setup', 'setup')] }));
    const kept = await call(['merge', fa, fb, '--keep-links']);
    assert.equal(kept.status, 0, kept.stderr);
    assert.deepEqual(hrefs(JSON.parse(kept.stdout)), ['./b.json#setup']);
    assert.equal(kept.stderr, '');
    const moved = await call(['merge', fa, fb]);
    assert.deepEqual(hrefs(JSON.parse(moved.stdout)), ['#setup']);
  }));
