import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { linkHover, readLinked } from './lsp-hover-link.js';
import { KIND, tocActions } from './lsp-toc.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const link = (href) => `{ "type": "paragraph", "content": [{ "type": "text", "value": "see", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const text = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Setup" },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "Fill the tank, check the oil and untie the bow line before you start the engine." }] },',
  `    ${link('#setup')},`,
  `    ${link('./other.json#a')},`,
  `    ${link('#nowhere')}`,
  '  ]',
  '}',
].join('\n');
// The position of the first character inside the address on `line`.
const on = (line) => ({ line, character: text.split('\n')[line].indexOf('"href": "') + '"href": "'.length + 1 });

test('hover on "#setup" shows the Setup heading, its level and the first words of its section', () => {
  const h = linkHover(text, on(4), null, () => assert.fail('a #link reads no file'));
  assert.equal(h.contents.kind, 'markdown');
  assert.match(h.contents.value, /^\*\*Setup\*\* \(h2\) in this doc\n\nFill the tank, check the oil/);
  assert.equal(h.range.start.line, 4);
});

test('hover on ./other.json#a reads other.json once and shows its heading', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-hover-'));
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(path.join(dir, 'other.json'), JSON.stringify({ blocks: [{ type: 'heading', level: 1, text: 'A' }, { type: 'paragraph', content: [{ type: 'text', value: 'Moorings are paid at the office.' }] }] }));
  const reads = [];
  const h = linkHover(text, on(5), file, (at) => (reads.push(at), readLinked(at)));
  assert.deepEqual(reads, [path.join(dir, 'other.json')]);
  assert.match(h.contents.value, /^\*\*A\*\* \(h1\) in `other\.json`\n\nMoorings are paid at the office\.$/);
  assert.equal(linkHover(text, on(5), path.join(dir, 'away', 'notes.json')), null, 'a linked file that is not there shows nothing');
});

test('hover on #nowhere says no such heading and names the closest; off a link it is null', () => {
  const near = text.replace('"#nowhere"', '"#setp"');
  assert.equal(linkHover(near, on(6), null).contents.value, 'No such heading `#setp` in this doc; the closest is `#setup`');
  assert.equal(linkHover(text, on(6), null).contents.value, 'No such heading `#nowhere` in this doc');
  assert.equal(linkHover(text, { line: 2, character: 10 }, null), null);
});

test('a doc with a stale toc offers Refresh contents whose edit equals toc --write; one with none offers Insert contents', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-toc-'));
  const file = path.join(dir, 'guide.json');
  const stale = JSON.stringify({ blocks: [{ type: 'heading', level: 1, text: 'Guide' }, { type: 'toc', items: [{ text: 'Old', level: 2, anchor: 'old' }] }, { type: 'heading', level: 2, text: 'Setup' }] }, null, 2) + '\n';
  fs.writeFileSync(file, stale);
  const uri = pathToFileURL(file).href;
  const [refresh, ...more] = tocActions(stale, uri);
  assert.equal(more.length, 0);
  assert.equal(refresh.title, 'Refresh contents');
  assert.equal(refresh.kind, KIND);
  const run = spawnSync(process.execPath, [BIN, 'toc', file, '--write'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const [edit] = refresh.edit.changes[uri];
  assert.deepEqual(edit.range.start, { line: 0, character: 0 });
  assert.equal(edit.newText, fs.readFileSync(file, 'utf8'));
  assert.deepEqual(tocActions(fs.readFileSync(file, 'utf8'), uri), [], 'a toc in step offers nothing');
  assert.deepEqual(tocActions(stale, uri, (kind) => kind === 'quickfix'), [], 'only quickfix leaves the contents actions out');

  const bare = JSON.stringify({ blocks: [{ type: 'heading', level: 1, text: 'Guide' }, { type: 'heading', level: 2, text: 'Setup' }] }, null, 2) + '\n';
  const [insert] = tocActions(bare, uri);
  assert.equal(insert.title, 'Insert contents');
  assert.deepEqual(JSON.parse(insert.edit.changes[uri][0].newText).blocks[1], { type: 'toc', items: [{ text: 'Guide', level: 1, anchor: 'guide' }, { text: 'Setup', level: 2, anchor: 'setup' }] });
  assert.deepEqual(tocActions(JSON.stringify({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'No headings.' }] }] }), uri), [], 'no headings, no contents');
});
