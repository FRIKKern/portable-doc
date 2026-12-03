// SPDX-License-Identifier: Apache-2.0
// anchors --unused names the heading anchors and block ids no doc in the folder links to.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { tocAnchors } from './anchors-unused.js';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-anchors-unused-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const h = (text, level = 2) => ({ type: 'heading', level, text });
const linked = (...hrefs) => ({ type: 'paragraph', content: hrefs.map((href) => ({ type: 'text', value: 'see ', marks: [{ type: 'link', href }] })) });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const toc = (...anchors) => ({ type: 'toc', items: anchors.map((anchor) => ({ text: anchor, level: 2, anchor })) });

// guide: Install is linked from tides, Usage only from its own toc, Appendix from nothing; faq is a block id notes links to.
const GUIDE = { title: 'Guide', blocks: [toc('usage'), h('Install'), h('Usage'), h('Appendix'), { id: 'faq', type: 'paragraph', text: 'Questions.' }] };
const TIDES = { title: 'Tides', blocks: [h('Tides'), linked('guide.json#install', '#tides', 'notes.json#notes')] };
const NOTES = { title: 'Notes', blocks: [h('Notes'), wiki('Guide#faq')] };

let n = 0;
function folder(docs) {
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

test('a section linked from another doc or a toc is used; one linked from nothing is listed', async () => {
  const dir = folder({ 'guide.json': GUIDE, 'tides.json': TIDES, 'notes.json': NOTES });
  const r = await call(['anchors', dir, '--unused']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${path.join(dir, 'guide.json')}:\n  #appendix  h2 Appendix\n`);
});

test('--ignore-toc lists the toc-linked section too; --json rows match', async () => {
  const dir = folder({ 'guide.json': GUIDE, 'tides.json': TIDES, 'notes.json': NOTES });
  const r = await call(['anchors', dir, '--unused', '--ignore-toc']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${path.join(dir, 'guide.json')}:\n  #usage  h2 Usage\n  #appendix  h2 Appendix\n`);
  const json = JSON.parse((await call(['anchors', dir, '--unused', '--json'])).stdout);
  assert.deepEqual(json, [{ file: path.join(dir, 'guide.json'), unused: [{ anchor: 'appendix', text: 'Appendix', level: 2 }] }]);
});

test('a wikilink [[Doc#Heading]] counts as a link, its heading matched as links --check matches it', async () => {
  const dir = folder({ 'guide.json': GUIDE, 'tides.json': TIDES, 'notes.json': { ...NOTES, blocks: [...NOTES.blocks, wiki('guide#Appendix')] } });
  const r = await call(['anchors', dir, '--unused']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `no unused anchors in 3 docs\n`);
});

test('top-level headings come first and --min-level 2 skips them; block ids follow the headings', async () => {
  const dir = folder({ 'a.json': { blocks: [h('Deep', 3), { id: 'p1', type: 'paragraph', text: 'x' }, h('Top', 1), h('Mid', 2)] } });
  const all = JSON.parse((await call(['anchors', dir, '--unused', '--json'])).stdout)[0].unused;
  assert.deepEqual(all.map((a) => [a.anchor, a.level]), [['top', 1], ['mid', 2], ['deep', 3], ['p1', null]]);
  const some = JSON.parse((await call(['anchors', dir, '--unused', '--json', '--min-level', '2'])).stdout)[0].unused;
  assert.deepEqual(some.map((a) => a.anchor), ['mid', 'deep', 'p1']);
});

test('a toc links only the items it shows: depth levels from its top one, default 2', () => {
  const items = [1, 2, 3].map((level) => ({ text: `L${level}`, level, anchor: `l${level}` }));
  assert.deepEqual(tocAnchors({ type: 'toc', items }), ['l1', 'l2']);
  assert.deepEqual(tocAnchors({ type: 'toc', depth: 3, items }), ['l1', 'l2', 'l3']);
  assert.deepEqual(tocAnchors({ type: 'toc', items: [{ text: '', level: 1, anchor: 'blank' }] }), []);
});

test('--unused with --since, --ignore-toc without --unused and a bad --min-level are usage errors', async () => {
  const dir = folder({ 'a.json': { blocks: [h('A')] } });
  for (const args of [['--unused', '--since', 'HEAD'], ['--ignore-toc'], ['--unused', '--min-level', '7']]) assert.equal((await call(['anchors', dir, ...args])).status, 2, args.join(' '));
});
