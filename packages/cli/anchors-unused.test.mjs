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
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });

let n = 0;
/** A folder of three docs: #install linked from tides.json, #setup only from guide's toc, #upgrading from nothing. */
function folder(extra = []) {
  const dir = path.join(tmp, `docs-${n++}`);
  fs.mkdirSync(dir);
  const put = (name, doc) => fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
  put('guide.json', {
    title: 'Guide',
    blocks: [heading(1, 'Guide'), { type: 'toc', items: [{ text: 'Setup', level: 2, anchor: 'setup' }] }, heading(2, 'Install'), heading(2, 'Setup'), heading(2, 'Upgrading'), { id: 'p7', type: 'paragraph', text: 'Old notes.' }],
  });
  put('tides.json', { title: 'Tides', blocks: [linked('#tides'), linked('guide.json#install'), linked('guide.json#p7'), ...extra] });
  put('notes.json', { title: 'Notes', blocks: [linked('./tides.json#tides'), linked('guide.json#guide'), linked('#notes')] });
  return dir;
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('--unused lists only the section nothing links to; a toc item counts as a link', async () => {
  const r = await call(['anchors', folder(), '--unused']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^\S*guide\.json:\n {2}#upgrading {2}h2 Upgrading\n$/);
});

test('--ignore-toc adds the section only a toc reaches, top-level headings first', async () => {
  const r = await call(['anchors', folder(), '--unused', '--ignore-toc']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /guide\.json:\n {2}#setup {2}h2 Setup\n {2}#upgrading {2}h2 Upgrading\n$/);
});

test('--json rows match, with level and heading text; --min-level 2 leaves h1s out', async () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'alone.json'), JSON.stringify({ blocks: [heading(1, 'Alone'), heading(3, 'Deep'), { id: 'b1', type: 'paragraph', text: 'x' }, heading(2, 'Mid')] }));
  const r = await call(['anchors', dir, '--unused', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout).map((d) => ({ ...d, file: path.basename(d.file) }));
  assert.deepEqual(rows, [
    { file: 'alone.json', unused: [{ anchor: 'alone', text: 'Alone', level: 1 }, { anchor: 'mid', text: 'Mid', level: 2 }, { anchor: 'deep', text: 'Deep', level: 3 }, { anchor: 'b1', text: null, level: null }] },
    { file: 'guide.json', unused: [{ anchor: 'upgrading', text: 'Upgrading', level: 2 }] },
  ]);
  const deep = JSON.parse((await call(['anchors', dir, '--unused', '--json', '--min-level', '2'])).stdout);
  assert.deepEqual(deep.find((d) => d.file.endsWith('alone.json')).unused.map((a) => a.anchor), ['mid', 'deep', 'b1']);
});

test('a wikilink [[Doc#Heading]] counts as a link to that heading', async () => {
  const r = await call(['anchors', folder([wiki('Guide#Upgrading')]), '--unused']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^no unused anchor in 3 docs\n$/);
});

test('--ignore-toc and --min-level go with --unused, and --unused not with --since', async () => {
  const dir = folder();
  for (const args of [['--ignore-toc'], ['--min-level', '2'], ['--unused', '--since', 'HEAD'], ['--unused', '--min-level', '7']]) {
    const r = await call(['anchors', dir, ...args]);
    assert.equal(r.status, 2, args.join(' '));
  }
});
