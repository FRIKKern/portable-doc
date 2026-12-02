// SPDX-License-Identifier: Apache-2.0
// graph --mermaid draws the links between docs as a Mermaid flowchart; graph --doc writes a map doc of it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-graph-mermaid-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const link = (href) => ({ type: 'paragraph', content: [{ type: 'link', href, children: [{ type: 'text', value: 'see' }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [] }] });
const docs = path.join(tmp, 'docs');
fs.mkdirSync(docs);
const write = (name, doc) => fs.writeFileSync(path.join(docs, name), JSON.stringify(doc));
// a links b twice and c by a wikilink, and nothing links a: the orphan. c has no title, so its file name shows.
write('a.json', { title: 'Start "here" [now]', blocks: [link('./b.json'), link('./b.json#top'), wiki('c')] });
write('b.json', { title: 'Bee', blocks: [link('./c.json')] });
write('c.json', { blocks: [link('./d.json')] });
write('d.json', { title: 'Dee', blocks: [link('./b.json')] });

const expected = [
  'flowchart LR',
  '  d_a["Start #quot;here#quot; [now]"]',
  '  d_b["Bee"]',
  '  d_c["c.json"]',
  '  d_d["Dee"]',
  '  d_a -->|2| d_b',
  '  d_a --> d_c',
  '  d_b --> d_c',
  '  d_c --> d_d',
  '  d_d --> d_b',
  '  classDef orphan stroke-dasharray: 5 5',
  '  class d_a orphan',
];

test('--mermaid prints a node per doc by title, an edge per linked pair with doubled links counted, the orphan styled', async () => {
  const r = await call(['graph', docs, '--mermaid']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.split('\n'), [...expected, '']);
  assert.equal((await call(['graph', docs, '--mermaid', '--dot'])).status, 2);
  assert.equal((await call(['graph', docs, '--mermaid', '--orphans'])).status, 2);
  assert.equal((await call(['graph', docs, '-o', path.join(tmp, 'x.json')])).status, 2);
});

test('--doc -o writes a valid map: heading, the diagram, a table of four linked rows and a one-item orphan list', async () => {
  const out = path.join(tmp, 'out');
  fs.mkdirSync(out);
  const file = path.join(out, 'map.json');
  const r = await call(['graph', docs, '--doc', '-o', file]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  const v = await call(['validate', file]);
  assert.equal(v.status, 0, v.stdout + v.stderr);
  const map = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(map.blocks.every((b) => typeof b.id === 'string' && b.id !== ''), 'an id on every block');
  assert.deepEqual(map.blocks.map((b) => b.type), ['heading', 'diagram', 'table', 'heading', 'list']);
  assert.equal(map.blocks[1].source, `${expected.join('\n')}\n`);
  const table = map.blocks[2];
  assert.deepEqual(table.head.map((c) => c[0].value), ['Doc', 'Out', 'In']);
  assert.deepEqual(
    table.rows.map((row) => [row[0][0].value, row[0][0].marks[0].href, row[1][0].value, row[2][0].value]),
    [
      ['Start "here" [now]', '../docs/a.json', '3', '0'],
      ['Bee', '../docs/b.json', '1', '3'],
      ['c.json', '../docs/c.json', '1', '2'],
      ['Dee', '../docs/d.json', '1', '1'],
    ],
  );
  assert.deepEqual(map.blocks[4].items.map((i) => [i[0].value, i[0].marks[0].href]), [['Start "here" [now]', '../docs/a.json']]);
  assert.equal((await call(['graph', docs, '--doc', '-o', path.join(docs, 'a.json')])).status, 2, '-o never overwrites an input');
});

test('over 200 docs --mermaid puts each folder in a subgraph', async () => {
  const big = path.join(tmp, 'big');
  for (const folder of ['one', 'two']) fs.mkdirSync(path.join(big, folder), { recursive: true });
  for (let i = 0; i < 201; i++) fs.writeFileSync(path.join(big, i < 100 ? 'one' : 'two', `n${i}.json`), JSON.stringify({ blocks: [] }));
  const r = await call(['graph', big, '--mermaid']);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n');
  const opened = lines.filter((l) => l.startsWith('  subgraph '));
  assert.equal(opened.length, 2, r.stdout.slice(0, 400));
  assert.ok(opened[0].endsWith(`["${path.join(big, 'one').split(path.sep).join('/')}"]`), opened[0]);
  assert.equal(lines.filter((l) => l === '  end').length, 2);
  assert.equal(lines.filter((l) => l.startsWith('    d_n')).length, 201);
});
