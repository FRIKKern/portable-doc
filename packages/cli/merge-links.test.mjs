// merge points links between its inputs inside the merged doc: b.json#setup becomes #setup,
// and a relative image or file link still names the file it named when the merged doc is in another folder.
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

const image = (src) => ({ type: 'image', src, alt: 'Harbour map' });
const addressesOf = (doc) => doc.blocks.flatMap((b) => (b.type === 'image' ? [b.src] : b.type === 'paragraph' ? [b.content[0].marks[0].href] : []));
// Addresses that name no file beside the doc, so no folder change touches them.
const FIXED = ['https://example.com/a?b=1#c', 'mailto:harbour@example.com', '/srv/map.png', '?page=2', ' https://example.com/spaced'];

/** a/x.json and b/y.json, each with its own img/kart.png: { files, written, before }, written the addresses as they are, before each file's bytes. */
function twoFolders(dir) {
  const docs = {
    a: ['x.json', [image('./img/kart.png'), linked('./extra.json#tides'), ...FIXED.map(linked)]],
    b: ['y.json', [heading('Use it', 'use'), image('./img/kart.png'), linked('img/kart.png?v=2#north'), linked('../a/x.json#nowhere'), linked('#use')]],
  };
  const files = Object.entries(docs).map(([name, [file, blocks]]) => {
    fs.mkdirSync(path.join(dir, name, 'img'), { recursive: true });
    fs.writeFileSync(path.join(dir, name, 'img', 'kart.png'), `the map of ${name}`);
    const full = path.join(dir, name, file);
    fs.writeFileSync(full, JSON.stringify({ title: 'Harbour', blocks }));
    return full;
  });
  fs.writeFileSync(path.join(dir, 'a', 'extra.json'), JSON.stringify({ blocks: [heading('Tides', 'tides')] }));
  const written = Object.values(docs).flatMap(([, blocks]) => addressesOf({ blocks }));
  return { files, written, before: files.map((f) => fs.readFileSync(f, 'utf8')) };
}

test('merge of two docs from two folders into a third: each image of the same name stays its own, and file links keep their files', () =>
  inTmp(async (dir) => {
    const { files, before } = twoFolders(dir);
    const out = path.join(dir, 'out', 'guide.json');
    fs.mkdirSync(path.dirname(out));
    const r = await call(['merge', ...files, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    const merged = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.deepEqual(addressesOf(merged), ['../a/img/kart.png', '../a/extra.json#tides', ...FIXED, '../b/img/kart.png', '../b/img/kart.png?v=2#north', '../a/x.json#nowhere', '#use']);
    const maps = merged.blocks.filter((b) => b.type === 'image').map((b) => fs.readFileSync(path.resolve(path.dirname(out), b.src), 'utf8'));
    assert.deepEqual(maps, ['the map of a', 'the map of b']);
    assert.ok(r.stderr.includes(`${files[1]}: /blocks/1: link ./img/kart.png -> ../b/img/kart.png\n`), r.stderr);
    assert.deepEqual(files.map((f) => fs.readFileSync(f, 'utf8')), before);
  }));

test('merge into another folder, then links --check on it: 0 missing', () =>
  inTmp(async (dir) => {
    for (const name of ['a', 'b']) {
      fs.mkdirSync(path.join(dir, name, 'img'), { recursive: true });
      fs.writeFileSync(path.join(dir, name, 'img', 'kart.png'), name);
      fs.writeFileSync(path.join(dir, name, `${name}.json`), JSON.stringify({ blocks: [heading(name, name), image('./img/kart.png'), linked('img/kart.png')] }));
    }
    const out = path.join(dir, 'guide.json');
    const r = await call(['merge', path.join(dir, 'a', 'a.json'), path.join(dir, 'b', 'b.json'), '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(out, 'utf8'))), ['./a/img/kart.png', 'a/img/kart.png', './b/img/kart.png', 'b/img/kart.png']);
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
    assert.match(c.stdout, / 0 missing;/);
  }));

test('merge leaves relative addresses as written with --keep-links and on stdout, and those of an input already in the -o folder', () =>
  inTmp(async (dir) => {
    const { files, written } = twoFolders(dir);
    const out = path.join(dir, 'a', 'guide.json');
    const kept = await call(['merge', ...files, '-o', out, '--keep-links']);
    assert.equal(kept.status, 0, kept.stderr);
    assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(out, 'utf8'))), written);
    for (const args of [[], ['-o', '-']]) {
      const r = await call(['merge', ...files, ...args]);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(addressesOf(JSON.parse(r.stdout)), written);
      assert.equal(r.stderr, '');
    }
    const beside = await call(['merge', ...files, '-o', out]);
    assert.equal(beside.status, 0, beside.stderr);
    assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(out, 'utf8'))), ['./img/kart.png', './extra.json#tides', ...FIXED, '../b/img/kart.png', '../b/img/kart.png?v=2#north', './x.json#nowhere', '#use']);
  }));
