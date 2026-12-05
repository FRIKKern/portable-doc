// SPDX-License-Identifier: Apache-2.0
// A paper-links ref that names a doc by its path (./guide.json, ../a.json#part) is a link: check finds
// it dead when the doc or its anchor is not there, and links and graph count it. A bare slug is a paper
// of the app's, no file here, so nothing checks it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-check-paper-links-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const at = (name) => path.join(tmp, name);
const write = (name, doc) => fs.writeFileSync(at(name), JSON.stringify(doc));
const seeAlso = (refs) => ({ type: 'paper-links', title: 'See also', refs });
write('index.json', {
  title: 'Home',
  blocks: [
    { type: 'heading', level: 1, text: 'Home' },
    seeAlso([
      { slug: './guide.json#install', title: 'The guide', reason: 'How to set it up.' },
      './missing.json',
      { slug: './guide.json#nowhere', title: 'A lost part' },
      { slug: 'an-app-paper', title: 'A paper of the app' },
    ]),
  ],
});
write('guide.json', { title: 'Guide', blocks: [{ type: 'heading', level: 2, id: 'install', text: 'Install' }] });

test('check names a ref to a missing doc and one to a missing anchor as dead links, at the block; the good ref and the bare slug pass', async () => {
  const r = await call(['check', '--json', '--only', 'links', tmp]);
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout).filter((row) => row.check === 'links');
  assert.deepEqual(rows.map((row) => [path.basename(row.file), row.rule, row.path]), [
    ['index.json', 'missing', '/blocks/1'],
    ['index.json', 'missing', '/blocks/1'],
  ]);
  assert.match(rows[0].message, /^\.\/missing\.json is not there/);
  assert.match(rows[1].message, /^\.\/guide\.json#nowhere is not there/);
});

test('links lists the doc refs with their titles, a ref with no title by its path', async () => {
  const r = await call(['links', '--json', at('index.json')]);
  const listed = JSON.parse(r.stdout);
  const rows = Array.isArray(listed) ? listed : listed.links;
  assert.deepEqual(rows.map((l) => [l.href, l.text]), [
    ['./guide.json#install', 'The guide'],
    ['./missing.json', './missing.json'],
    ['./guide.json#nowhere', 'A lost part'],
  ]);
});

test('graph counts a doc ref as an edge, and its backlink lists the ref', async () => {
  const r = await call(['graph', '--json', tmp]);
  assert.equal(r.status, 0, r.stderr);
  const { edges } = JSON.parse(r.stdout);
  assert.ok(edges.some((e) => path.basename(e.from) === 'index.json' && path.basename(e.to) === 'guide.json' && e.href === './guide.json#install'), JSON.stringify(edges));
  const back = await call(['graph', tmp, '--to', 'guide.json']);
  assert.match(back.stdout, /index\.json {2}\/blocks\/1 {2}The guide/);
});
