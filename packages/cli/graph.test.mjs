// SPDX-License-Identifier: Apache-2.0
// graph <folder> maps which docs link to which: counts, --to backlinks, --orphans, --dot and --json.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-graph-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['graph', ...args], io);
  return r;
}

const para = (content) => ({ type: 'paragraph', content });
const docs = path.join(tmp, 'docs');
fs.mkdirSync(docs);
const write = (name, doc) => fs.writeFileSync(path.join(docs, name), JSON.stringify(doc));
// index links to guide by a relative address with an #anchor; guide links to tides by a wikilink naming its title.
write('index.json', { title: 'Home', blocks: [{ type: 'heading', level: 1, text: 'Home' }, para([{ type: 'link', href: './guide.json#install', children: [{ type: 'text', value: 'the guide' }] }])] });
write('guide.json', { title: 'Guide', blocks: [{ type: 'heading', level: 2, id: 'install', text: 'Install' }, para([{ type: 'text', value: 'See ' }, { type: 'wikilink', target: 'Tide tables', children: [] }, { type: 'text', value: ' and ' }, { type: 'wikilink', target: '#install', children: [] }])] });
write('tides.json', { title: 'Tide tables', blocks: [para([{ type: 'text', value: 'High water at noon.' }])] });
const at = (name) => path.join(docs, name);

test('a folder of three docs with a relative link and a wikilink gives two edges, a self-link none', async () => {
  const r = await call([docs, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const { nodes, edges } = JSON.parse(r.stdout);
  assert.deepEqual(edges.map((e) => [path.basename(e.from), path.basename(e.to), e.href, e.path]), [
    ['guide.json', 'tides.json', '[[Tide tables]]', '/blocks/1'],
    ['index.json', 'guide.json', './guide.json#install', '/blocks/1'],
  ]);
  assert.deepEqual(nodes.map((n) => [path.basename(n.file), n.out, n.in]), [['guide.json', 1, 1], ['index.json', 1, 0], ['tides.json', 0, 1]]);
  const text = await call([docs]);
  assert.equal(text.stdout, `${at('guide.json')}  1 out  1 in\n${at('index.json')}  1 out  0 in\n${at('tides.json')}  0 out  1 in\n`);
});

test('--to lists one backlink with its block path and words; a doc not in the graph is exit 2', async () => {
  const r = await call([docs, '--to', 'guide.json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${at('index.json')}  /blocks/1  the guide\n`);
  assert.equal((await call([docs, '--to', 'index.json'])).stdout, `${at('index.json')}: no backlinks\n`);
  const missing = await call([docs, '--to', 'guid.json']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--to guid\.json is not a doc in the graph; did you mean guide\.json\?/);
});

test('--orphans names the third doc and exits 1; --root-doc exempts it', async () => {
  const r = await call([docs, '--orphans']);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, `${at('index.json')}\n`);
  const rooted = await call([docs, '--orphans', '--root-doc', 'index.json']);
  assert.equal(rooted.status, 0);
  assert.equal(rooted.stdout, 'no orphans\n');
  assert.equal((await call([docs, '--root-doc', 'index.json'])).status, 2);
});

test('--dot writes each doc and each linked pair as Graphviz', async () => {
  const r = await call([docs, '--dot']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^digraph docs \{\n/);
  assert.ok(r.stdout.includes(`  "${at('index.json')}" -> "${at('guide.json')}";\n`), r.stdout);
  assert.ok(r.stdout.includes(`  "${at('guide.json')}" -> "${at('tides.json')}";\n`), r.stdout);
  assert.equal((await call([docs, '--dot', '--json'])).status, 2);
});
