// SPDX-License-Identifier: Apache-2.0
// anchors --unused lists the heading anchors and block ids no doc in the folder links to.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-anchors-unused-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const heading = (level, text) => ({ type: 'heading', level, text });
const para = (id, content) => ({ id, type: 'paragraph', content });
const link = (href, value) => [{ type: 'text', value, marks: [{ type: 'link', href }] }];

// guide.json: Install is linked from tides.json, Setup from the toc, Limits from nothing.
const GUIDE = {
  title: 'Guide',
  blocks: [heading(1, 'Guide'), { type: 'toc', items: [{ text: 'Setup', level: 2, anchor: 'setup' }] }, heading(2, 'Install'), heading(2, 'Setup'), heading(2, 'Limits')],
};
const TIDES = { title: 'Tides', blocks: [heading(1, 'Tides'), para('p1', link('guide.json#install', 'how to install')), para('p2', link('#tides', 'top'))] };
const HARBOUR = { title: 'Harbour', blocks: [heading(1, 'Harbour'), para('p3', [{ type: 'wikilink', target: 'Guide#Guide', children: [{ type: 'text', value: 'the guide' }] }]), para('p4', link('tides.json#p1', 'the tide link'))] };

let n = 0;
function folder(docs = { 'guide.json': GUIDE, 'tides.json': TIDES, 'harbour.json': HARBOUR }) {
  const dir = path.join(tmp, `docs-${n++}`);
  fs.mkdirSync(dir);
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
  return dir;
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const unused = async (...args) => {
  const r = await call(['anchors', ...args, '--json']);
  assert.equal(r.status, 0, r.stderr);
  return Object.fromEntries(JSON.parse(r.stdout).map((d) => [path.basename(d.file), d.unused.map((u) => u.anchor)]));
};

test('only the section nothing links to is listed; a cross-doc link, a toc item and a wikilink count', async () => {
  const dir = folder();
  const docs = await unused(dir, '--unused', '--min-level', '2');
  assert.deepEqual(docs['guide.json'], ['limits']);
  // tides' h1 and p1 are linked (#tides, tides.json#p1); p2 is not. h1s nothing links to are left out.
  assert.deepEqual(docs['tides.json'], ['p2']);
  assert.deepEqual(docs['harbour.json'], ['p3', 'p4']);
});

test('without --min-level an h1 nothing links to is listed first, block ids last', async () => {
  const dir = folder();
  const docs = await unused(dir, '--unused');
  assert.deepEqual(docs['harbour.json'], ['harbour', 'p3', 'p4']);
  // [[Guide#Guide]] reaches guide.json's h1, so it is not listed.
  assert.deepEqual(docs['guide.json'], ['limits']);
});

test('--ignore-toc lists the section only the toc reaches', async () => {
  const dir = folder();
  const docs = await unused(dir, '--unused', '--ignore-toc', '--min-level', '2');
  assert.deepEqual(docs['guide.json'], ['setup', 'limits']);
});

test('a [[Doc#Heading]] wikilink counts as a link, its case ignored as render ignores it', async () => {
  const notes = { title: 'Notes', blocks: [para('n1', [{ type: 'wikilink', target: 'guide#limits' }])] };
  const dir = folder({ 'guide.json': GUIDE, 'notes.json': notes });
  const docs = await unused(dir, '--unused', '--min-level', '2');
  assert.deepEqual(docs['guide.json'], ['install']);
});

test('--json rows are { file, unused: [{ anchor, text, level }] }; text lists by doc', async () => {
  const dir = folder();
  const r = await call(['anchors', dir, '--unused', '--json']);
  const rows = JSON.parse(r.stdout);
  const guide = rows.find((d) => d.file.endsWith('guide.json'));
  assert.deepEqual(guide.unused, [{ anchor: 'limits', text: 'Limits', level: 2 }]);
  assert.deepEqual(rows.find((d) => d.file.endsWith('harbour.json')).unused.at(-1), { anchor: 'p4', text: null, level: null });
  const text = await call(['anchors', path.join(dir, 'guide.json'), path.join(dir, 'tides.json'), '--unused', '--min-level', '2']);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /guide\.json:\n {2}#limits {2}Limits \(h2\)\n/);
  // tides.json's p1 link was harbour's; without harbour.json it is unused.
  assert.match(text.stdout, /tides\.json:\n {2}#p1 {2}\(block id\)\n {2}#p2 {2}\(block id\)\n$/);
});

test('nothing unused says so; the --unused flags are refused without it', async () => {
  const dir = folder({ 'one.json': { blocks: [heading(2, 'Top'), para('p', link('#top', 'up')), para('q', link('#p', 'back'))] } });
  assert.match((await call(['anchors', dir, '--unused'])).stdout, /one\.json:\n {2}#q {2}\(block id\)\n$/);
  fs.writeFileSync(path.join(dir, 'two.json'), JSON.stringify({ blocks: [para('r', link('one.json#q', 'there'))] }));
  fs.writeFileSync(path.join(dir, 'three.json'), JSON.stringify({ blocks: [para('s', link('two.json#r', 'there')), para('t', link('#s', 'up'))] }));
  fs.writeFileSync(path.join(dir, 'four.json'), JSON.stringify({ blocks: [para('u', link('three.json#t', 'there')), para('v', link('#u', 'up'))] }));
  // v is the one left; link it from one.json's own words and the folder has nothing unused.
  const one = { blocks: [heading(2, 'Top'), para('p', link('#top', 'up')), para('q', [...link('#p', 'back'), ...link('four.json#v', ' on')])] };
  fs.writeFileSync(path.join(dir, 'one.json'), JSON.stringify(one));
  const none = await call(['anchors', dir, '--unused', '--json']);
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.stdout.trim(), '[]');
  assert.equal((await call(['anchors', dir, '--unused'])).stdout, 'no unused anchors in 4 docs\n');
  for (const args of [['--ignore-toc'], ['--min-level', '2'], ['--unused', '--since', 'HEAD'], ['--unused', '--min-level', '7']]) {
    assert.equal((await call(['anchors', dir, ...args])).status, 2, args.join(' '));
  }
});
