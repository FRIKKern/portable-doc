// SPDX-License-Identifier: Apache-2.0
// `portable-doc anchors --unused`: the headings and block ids no doc in the folder links to, counting a link
// from another doc, a #name in the same doc, a [[Doc#Heading]] wikilink and a toc block (unless --ignore-toc).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-anchors-unused-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const heading = (level, text, extra = {}) => ({ type: 'heading', level, text, ...extra });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });

// guide.json: Install is linked from notes.json, Guide by a wikilink, Fees from nothing.
// index.json: Start here is linked only by its toc block.
const GUIDE = { title: 'Guide', blocks: [heading(1, 'Guide'), heading(2, 'Install'), heading(2, 'Fees')] };
const INDEX = { title: 'Index', blocks: [{ type: 'toc' }, heading(2, 'Start here')] };
const NOTES = { title: 'Notes', blocks: [linked('./guide.json#install'), wiki('Guide#Guide')] };

let n = 0;
function folder(docs) {
  const dir = path.join(tmp, `run-${n++}`);
  fs.mkdirSync(dir);
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  return dir;
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('a section linked from another doc, one linked from a toc and one linked from nothing: only the last is listed', async () => {
  const dir = folder({ 'guide.json': GUIDE, 'index.json': INDEX, 'notes.json': NOTES });
  const r = await call(['anchors', '--unused', dir]);
  assert.deepEqual([r.status, r.stderr], [0, '']);
  assert.equal(r.stdout, `${path.join(dir, 'guide.json')}:\n  h2 #fees  Fees\n`);
});

test('--ignore-toc adds the heading only a toc block links to', async () => {
  const dir = folder({ 'guide.json': GUIDE, 'index.json': INDEX, 'notes.json': NOTES });
  const r = await call(['anchors', '--unused', '--ignore-toc', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${path.join(dir, 'guide.json')}:\n  h2 #fees  Fees\n${path.join(dir, 'index.json')}:\n  h2 #start-here  Start here\n`);
});

test('--json rows match the listed ones: { file, unused: [{ anchor, text, level }] }', async () => {
  const dir = folder({ 'guide.json': GUIDE, 'index.json': INDEX, 'notes.json': NOTES });
  const r = await call(['anchors', '--unused', '--ignore-toc', '--json', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [
    { file: path.join(dir, 'guide.json'), unused: [{ anchor: 'fees', text: 'Fees', level: 2 }] },
    { file: path.join(dir, 'index.json'), unused: [{ anchor: 'start-here', text: 'Start here', level: 2 }] },
  ]);
});

test('a wikilink [[Doc#Heading]] counts as a link, case ignored; without it the heading is listed', async () => {
  const unlinked = folder({ 'guide.json': GUIDE, 'notes.json': { title: 'Notes', blocks: [linked('./guide.json#install')] } });
  const before = await call(['anchors', '--unused', unlinked]);
  assert.equal(before.stdout, `${path.join(unlinked, 'guide.json')}:\n  h1 #guide  Guide\n  h2 #fees  Fees\n`);
  const dir = folder({ 'guide.json': GUIDE, 'notes.json': { ...NOTES, blocks: [...NOTES.blocks, wiki('guide#fees')] } });
  const r = await call(['anchors', '--unused', dir]);
  assert.deepEqual([r.status, r.stdout], [0, 'every anchor is linked\n']);
});

test('block ids come after the headings, a #name in the same doc links one, and --min-level 2 leaves out h1s', async () => {
  const doc = { blocks: [{ type: 'paragraph', id: 'tip', text: 'A tip.' }, heading(2, 'Tides'), heading(1, 'Top'), { type: 'paragraph', id: 'note', text: 'A note.' }, linked('#note')] };
  const dir = folder({ 'a.json': doc });
  const r = await call(['anchors', '--unused', dir]);
  assert.equal(r.stdout, `${path.join(dir, 'a.json')}:\n  h1 #top  Top\n  h2 #tides  Tides\n  id #tip  paragraph\n`);
  const deeper = await call(['anchors', '--unused', '--min-level', '2', '--json', dir]);
  assert.deepEqual(JSON.parse(deeper.stdout)[0].unused.map((u) => u.anchor), ['tides', 'tip']);
});

test('without --unused every anchor is listed in document order; stdin and a bad --min-level are usage errors', async () => {
  const dir = folder({ 'guide.json': GUIDE });
  const r = await call(['anchors', path.join(dir, 'guide.json')]);
  assert.equal(r.stdout, `${path.join(dir, 'guide.json')}:\n  h1 #guide  Guide\n  h2 #install  Install\n  h2 #fees  Fees\n`);
  assert.equal((await call(['anchors', '-'])).status, 2);
  assert.equal((await call(['anchors', dir, '--min-level', '7'])).status, 2);
  assert.equal((await call(['anchors', dir, '--ignore-toc'])).status, 2);
});
