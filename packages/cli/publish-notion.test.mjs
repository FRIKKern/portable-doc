// SPDX-License-Identifier: Apache-2.0
// publish --to notion: a folder of docs as the Markdown tree, or zip, Notion's import takes, read back by import --notion.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { notionPages, safeName } from './publish-notion.js';
import { unzip } from './zip.js';

const text = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
const tmp = () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-notion-')));
  made.push(dir);
  return dir;
};

function folder(docs) {
  const dir = tmp();
  for (const [name, body] of Object.entries(docs)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), Buffer.isBuffer(body) ? body : JSON.stringify(body));
  }
  return dir;
}

async function run(args) {
  const r = { stdout: '', stderr: '' };
  r.status = await main(args, { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  return r;
}

// Four docs in two levels: the top page and a page whose title has / and :, a guide folder with its index and one page.
const HARBOUR = {
  'src/index.json': {
    title: 'Harbour',
    blocks: [{ type: 'callout', tone: 'info', title: 'Before you sail', content: [text('Read the tide tables.')] }, para(text('The guide', './guide/index.json'), text(' and '), text('the plans', './notes.json'))],
  },
  'src/notes.json': { title: 'Q1/Q2: plans', blocks: [{ type: 'expandable', summary: 'Moorings', blocks: [para(text('Twelve new buoys.'))] }, para(text('Back home', './index.json'))] },
  'src/guide/index.json': { title: 'Guide', blocks: [para(text('Setup', './setup.json'), text(' then '), text('plans', '../notes.json'))] },
  'src/guide/setup.json': { title: 'Setup', blocks: [para(text('Rig the boat.')), { type: 'image', src: './img/map.png', alt: 'A map' }, para(text('Up', './index.json'))] },
  'src/guide/img/map.png': png,
};

const TREE = ['Guide.md', 'Guide/Setup.md', 'Guide/Setup/map.png', 'Harbour.md', 'Q1 Q2 plans.md'];

test('a folder of docs publishes to the nested tree Notion imports, links as relative .md paths and images in the page folder', async () => {
  const dir = folder(HARBOUR);
  const out = path.join(dir, 'notion');
  const r = await run(['publish', path.join(dir, 'src'), '--to', 'notion', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /4 pages and 1 image written for notion/);
  const files = fs.readdirSync(out, { recursive: true }).map((f) => f.split(path.sep).join('/')).filter((f) => fs.statSync(path.join(out, f)).isFile() && !f.startsWith('.'));
  assert.deepEqual(files.sort(), TREE);
  const read = (rel) => fs.readFileSync(path.join(out, rel), 'utf8');
  assert.match(read('Harbour.md'), /^> 💡 \*\*Before you sail\*\*/m);
  assert.match(read('Harbour.md'), /\[The guide\]\(\.\/Guide\.md\) and \[the plans\]\(\.\/Q1%20Q2%20plans\.md\)/);
  assert.match(read('Q1 Q2 plans.md'), /^- ▸ Moorings/m);
  assert.match(read('Q1 Q2 plans.md'), /\[Back home\]\(\.\/Harbour\.md\)/);
  assert.match(read('Guide.md'), /\[Setup\]\(\.\/Guide\/Setup\.md\) then \[plans\]\(\.\/Q1%20Q2%20plans\.md\)/);
  assert.match(read('Guide/Setup.md'), /!\[A map\]\(\.\/Setup\/map\.png\)/);
  assert.match(read('Guide/Setup.md'), /\[Up\]\(\.\.\/Guide\.md\)/);
});

test('titles become names safe on every platform, a clash numbered, case ignored', () => {
  assert.equal(safeName('Q1/Q2: plans'), 'Q1 Q2 plans');
  assert.equal(safeName('a\\b*c?"d"<e>|f'), 'a b c d e f');
  assert.equal(safeName(' .hidden. '), 'hidden');
  assert.equal(safeName('CON'), 'CON page');
  assert.equal(safeName('...'), 'Untitled');
  assert.ok(Buffer.byteLength(safeName('å'.repeat(300))) <= 200);
  const { pages } = notionPages([
    { id: 'a', title: 'Same' },
    { id: 'b', title: 'same' },
    { id: 'c', title: 'Same 2' },
    { id: 'd/index', title: 'Same' },
    { id: 'd/e', title: 'Same' },
  ]);
  assert.deepEqual(Object.fromEntries(pages), { a: 'Same.md', b: 'same 2.md', c: 'Same 2 2.md', 'd/index': 'Same 3.md', 'd/e': 'Same 3/Same.md' });
});

test('-o x.zip writes the same tree as one zip, and two runs give the same bytes', async () => {
  const dir = folder(HARBOUR);
  const zipped = (name) => path.join(dir, name);
  for (const name of ['one.zip', 'two.zip']) {
    const r = await run(['publish', path.join(dir, 'src'), '--to', 'notion', '-o', zipped(name)]);
    assert.equal(r.status, 0, r.stderr);
  }
  const bytes = fs.readFileSync(zipped('one.zip'));
  assert.ok(bytes.equals(fs.readFileSync(zipped('two.zip'))));
  assert.deepEqual(unzip(bytes).map((e) => e.name), TREE);
  const dry = await run(['publish', path.join(dir, 'src'), '--to', 'notion', '-o', zipped('three.zip'), '--dry-run']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.equal(fs.existsSync(zipped('three.zip')), false);
  assert.equal((await run(['publish', path.join(dir, 'src'), '--to', 'notion', '-o', path.join(dir, 'w'), '--watch'])).status, 2);
});

test('import --notion reads the zip back: the same words, and links that reach their docs', async () => {
  const dir = folder(HARBOUR);
  assert.equal((await run(['publish', path.join(dir, 'src'), '--to', 'notion', '-o', path.join(dir, 'n.zip')])).status, 0);
  const unpacked = path.join(dir, 'unpacked');
  for (const e of unzip(fs.readFileSync(path.join(dir, 'n.zip')))) {
    fs.mkdirSync(path.dirname(path.join(unpacked, e.name)), { recursive: true });
    fs.writeFileSync(path.join(unpacked, e.name), e.data);
  }
  const back = path.join(dir, 'back');
  const r = await run(['import', unpacked, '--notion', '-o', back]);
  assert.equal(r.status, 0, r.stderr);
  const docs = fs.readdirSync(back, { recursive: true }).map((f) => f.split(path.sep).join('/')).filter((f) => f.endsWith('.json'));
  assert.equal(docs.length, 4, docs.join(', '));
  const all = docs.map((f) => fs.readFileSync(path.join(back, f), 'utf8')).join('\n');
  for (const words of ['Before you sail', 'Read the tide tables.', 'Moorings', 'Twelve new buoys.', 'Rig the boat.', 'The guide', 'Back home']) assert.ok(all.includes(words), words);
  let links = 0;
  for (const f of docs) {
    for (const [, href] of fs.readFileSync(path.join(back, f), 'utf8').matchAll(/"href":\s*"([^"]+)"/g)) {
      if (!/\.json(?:#|$)/.test(href)) continue;
      links++;
      assert.ok(fs.existsSync(path.resolve(path.dirname(path.join(back, f)), decodeURIComponent(href.replace(/#.*$/, '')))), `${f}: ${href}`);
    }
  }
  assert.equal(links, 6);
});
