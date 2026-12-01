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

const heading = (id, text) => ({ type: 'heading', level: 2, id, text });
const marked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const node = (href) => ({ type: 'paragraph', content: [{ type: 'link', href, children: [{ type: 'text', value: 'back' }] }] });
const hrefs = (blocks) => blocks.filter((b) => Array.isArray(b.content)).map((b) => b.content[0].marks?.[0].href ?? b.content[0].href);
const write = (file, doc) => fs.writeFileSync(file, JSON.stringify(doc));

test('split then merge: links between the parts point inside the merged doc, and links --check finds every one', () =>
  inTmp(async (dir) => {
    const doc = path.join(dir, 'guide.json');
    write(doc, { title: 'Guide', blocks: [heading('intro', 'Intro'), marked('02-setup.json#setup'), heading('setup', 'Setup'), node('./01-intro.json')] });
    const parts = path.join(dir, 'parts');
    assert.equal((await call(['split', doc, '-o', parts])).status, 0);
    assert.equal((await call(['links', '--check', parts])).status, 0, 'the parts link each other');
    fs.mkdirSync(path.join(dir, 'out'));
    const out = path.join(dir, 'out', 'guide.json');
    const r = await call(['merge', parts, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /01-intro\.json: \/blocks\/1: link 02-setup\.json#setup -> #setup\n/);
    assert.match(r.stderr, /02-setup\.json: \/blocks\/1: link \.\/01-intro\.json -> #intro\n/);
    assert.deepEqual(hrefs(JSON.parse(fs.readFileSync(out, 'utf8')).blocks), ['#setup', '#intro']);
    const check = await call(['links', '--check', out]);
    assert.equal(check.status, 0, check.stdout);
    assert.match(check.stdout, /^2 relative or #name links checked, 0 missing;/);
  }));

test('a link to a renamed id follows the rename; an https link is untouched; --keep-links leaves every address', () =>
  inTmp(async (dir) => {
    const [fa, fb] = ['a.json', 'b.json'].map((n) => path.join(dir, n));
    write(fa, { blocks: [heading('intro', 'Start'), marked('b.json#intro'), marked('./b.json#setup'), marked('https://example.com/b.json#intro')] });
    write(fb, { blocks: [heading('intro', 'Intro'), heading('setup', 'Setup')] });
    const r = await call(['merge', fa, fb]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /b\.json: \/blocks\/0: id intro -> intro-2\n/);
    assert.match(r.stderr, /a\.json: \/blocks\/1: link b\.json#intro -> #intro-2\n/);
    assert.match(r.stderr, /a\.json: \/blocks\/2: link \.\/b\.json#setup -> #setup\n/);
    assert.doesNotMatch(r.stderr, /https/);
    assert.deepEqual(hrefs(JSON.parse(r.stdout).blocks), ['#intro-2', '#setup', 'https://example.com/b.json#intro']);
    const kept = await call(['merge', fa, fb, '--keep-links']);
    assert.equal(kept.status, 0, kept.stderr);
    assert.doesNotMatch(kept.stderr, /link/);
    assert.deepEqual(hrefs(JSON.parse(kept.stdout).blocks), ['b.json#intro', './b.json#setup', 'https://example.com/b.json#intro']);
  }));

test('a bare link to an input goes to its --headings heading', () =>
  inTmp(async (dir) => {
    const [fa, fb] = ['a.json', 'b.json'].map((n) => path.join(dir, n));
    write(fa, { title: 'Start', blocks: [marked('b.json')] });
    write(fb, { title: 'Use it', blocks: [{ type: 'paragraph', text: 'Open a doc.' }] });
    const r = await call(['merge', fa, fb, '--headings']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(hrefs(JSON.parse(r.stdout).blocks), ['#use-it']);
  }));
