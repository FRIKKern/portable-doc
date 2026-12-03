// SPDX-License-Identifier: Apache-2.0
// relink --redirects map.json moves each link to an anchor that anchors --redirects names as renamed: #install in
// the doc, ./guide.json#install and [[Guide#install]] elsewhere; a stale entry is skipped; --dry-run writes nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-relink-redirects-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const link = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const heading = (text) => ({ type: 'heading', level: 2, text });
const GUIDE = { title: 'Guide', blocks: [heading('Guide'), { type: 'paragraph', content: [link('#install', 'see below')] }, heading('Installation'), heading('Usage')] };
const NOTES = {
  title: 'Notes',
  blocks: [
    { type: 'paragraph', content: [link('./guide.json#install', 'install it'), { type: 'text', value: ' or ' }, link('./guide.json#usage', 'use it')] },
    { type: 'paragraph', content: [{ type: 'wikilink', target: 'Guide#Install', children: [{ type: 'text', value: 'Install' }] }] },
  ],
};
const put = (file, value) => fs.writeFileSync(file, typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);
const read = (file) => fs.readFileSync(file, 'utf8');

let n = 0;
/** A folder with guide.json (Install renamed to Installation), notes.json linking it, and a map beside the folder. */
function site(entries = [{ doc: 'guide.json', from: 'install', to: 'installation' }]) {
  const dir = path.join(tmp, `site-${n++}`);
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  put(path.join(dir, 'docs', 'guide.json'), GUIDE);
  put(path.join(dir, 'docs', 'notes.json'), NOTES);
  put(path.join(dir, 'map.json'), entries);
  return { dir, docs: path.join(dir, 'docs'), map: path.join(dir, 'map.json'), guide: path.join(dir, 'docs', 'guide.json'), notes: path.join(dir, 'docs', 'notes.json') };
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('--redirects moves #install in guide.json and ./guide.json#install and [[Guide#Install]] in notes.json', async () => {
  const s = site();
  const r = await call(['relink', '--redirects', s.map, s.docs]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  assert.match(r.stdout, /guide\.json: \/blocks\/1: #install -> #installation\n/);
  assert.match(r.stdout, /notes\.json: \/blocks\/0: \.\/guide\.json#install -> \.\/guide\.json#installation\n/);
  assert.match(r.stdout, /notes\.json: \/blocks\/1: \[\[Guide#Install\]\] -> \[\[Guide#installation\]\]\n/);
  assert.equal(r.stdout.split('\n').length - 1, 3, r.stdout);
  const guide = JSON.parse(read(s.guide));
  assert.equal(guide.blocks[1].content[0].marks[0].href, '#installation');
  const notes = JSON.parse(read(s.notes));
  assert.equal(notes.blocks[0].content[0].marks[0].href, './guide.json#installation');
  assert.equal(notes.blocks[0].content[2].marks[0].href, './guide.json#usage');
  assert.equal(notes.blocks[1].content[0].target, 'Guide#installation');
});

test('an entry whose old anchor is still in its doc is skipped with its line, and the others still move', async () => {
  const s = site([
    { doc: 'docs/guide.json', from: 'usage', to: 'using' },
    { doc: 'docs/guide.json', from: 'install', to: 'installation' },
  ]);
  const r = await call(['relink', '--redirects', s.map, s.docs]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /docs\/guide\.json#usage -> #using skipped: #usage is still in the doc, so the redirect is stale\n/);
  assert.equal(JSON.parse(read(s.notes)).blocks[0].content[2].marks[0].href, './guide.json#usage');
  assert.equal(JSON.parse(read(s.notes)).blocks[0].content[0].marks[0].href, './guide.json#installation');
  const json = await call(['relink', '--redirects', s.map, s.docs, '--json', '--dry-run']);
  assert.deepEqual(JSON.parse(json.stdout), [{ skipped: [{ doc: 'docs/guide.json', from: 'usage', to: 'using', why: '#usage is still in the doc, so the redirect is stale' }] }]);
});

test('--dry-run names each place and writes nothing, exit 1; --json gives the places', async () => {
  const s = site();
  const before = [read(s.guide), read(s.notes)];
  const r = await call(['relink', '--redirects', s.map, s.docs, '--dry-run']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout.split('\n').length - 1, 3, r.stdout);
  assert.deepEqual([read(s.guide), read(s.notes)], before);
  const json = await call(['relink', '--redirects', s.map, s.docs, '--dry-run', '--json']);
  assert.equal(json.status, 1);
  assert.deepEqual(JSON.parse(json.stdout), [
    { file: s.guide, path: '/blocks/1', from: '#install', to: '#installation' },
    { file: s.notes, path: '/blocks/0', from: './guide.json#install', to: './guide.json#installation' },
    { file: s.notes, path: '/blocks/1', from: '[[Guide#Install]]', to: '[[Guide#installation]]' },
  ]);
  assert.deepEqual([read(s.guide), read(s.notes)], before);
});

test('a map that is not a redirects map, --dry-run without --redirects, and stdin are usage errors', async () => {
  const s = site();
  put(s.map, '{"doc": "guide.json"}');
  assert.equal((await call(['relink', '--redirects', s.map, s.docs])).status, 2);
  assert.equal((await call(['relink', './a.json', './b.json', s.docs, '--dry-run'])).status, 2);
  assert.equal((await call(['relink', '--redirects', s.map])).status, 2);
});
