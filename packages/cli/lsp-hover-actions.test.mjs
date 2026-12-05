import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { run as toc } from './commands/toc.js';
import { contentsActions } from './lsp-contents.js';
import { linkHover } from './lsp-link-hover.js';
import { lineStarts, offsetAt } from './lsp-text.js';

const lines = (...rows) => rows.join('\n');
const para = (text) => `    { "type": "paragraph", "text": "${text}" }`;
const link = (href) => `    { "type": "paragraph", "content": [{ "type": "text", "value": "see", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const guide = lines(
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Intro" },',
  `${para('Boats leave at noon.')},`,
  '    { "type": "heading", "level": 2, "text": "Setup" },',
  `${para('Tie the bow line to the cleat, then the stern line, and leave slack for the tide.')},`,
  `${para('Pay at the harbour office before you go ashore.')},`,
  '    { "type": "heading", "level": 2, "text": "Somewhere" },',
  `${link('#setup')},`,
  `${link('./other.json#a')},`,
  `${link('#nowhere')}`,
  '  ]',
  '}',
);
// The place inside the href string on a line.
const on = (text, line) => ({ line, character: text.split('\n')[line].indexOf('"href"') + 10 });

/** `text` with an action's edits to `uri` applied. */
function applied(text, action, uri) {
  const starts = lineStarts(text);
  for (const e of [...action.edit.changes[uri]].reverse()) text = text.slice(0, offsetAt(text, starts, e.range.start)) + e.newText + text.slice(offsetAt(text, starts, e.range.end));
  return text;
}

/** What portable-doc toc --write makes of `text`. */
async function tocWrite(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-toc-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, text);
  const io = { stdout: () => {}, stderr: (s) => assert.fail(s) };
  assert.equal(await toc([file, '--write'], io), 0);
  return fs.readFileSync(file, 'utf8');
}

test('lsp hover on "#setup" shows the Setup heading, its level and the first words of its section', () => {
  const hover = linkHover(guide, on(guide, 8), null);
  assert.equal(hover.contents.kind, 'markdown');
  assert.match(hover.contents.value, /^\*\*Setup\*\* \(heading, level 2\)\n\nTie the bow line to the cleat, then the stern line, and leave slack for the tide\. Pay at the harbour office/);
  assert.doesNotMatch(hover.contents.value, /Boats|Somewhere|see/, 'only the words of its own section');
  assert.deepEqual(hover.range.start.line, 8);
  assert.equal(linkHover(guide, { line: 2, character: 30 }, null), null, 'no link there, no hover');
});

test('lsp hover on ./other.json#a reads other.json once and shows its heading', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-hover-'));
  const other = path.join(dir, 'other.json');
  fs.writeFileSync(other, JSON.stringify({ blocks: [{ type: 'heading', level: 3, text: 'A' }, { type: 'paragraph', text: 'Moorings cost ten a night.' }] }));
  const file = path.join(dir, 'guide.json');
  const reads = [];
  const io = { size: (f) => fs.statSync(f).size, read: (f) => (reads.push(f), fs.readFileSync(f, 'utf8')) };
  const hover = linkHover(guide, on(guide, 9), file, () => undefined, io);
  assert.equal(hover.contents.value, '**A** (heading, level 3) in ./other.json\n\nMoorings cost ten a night.');
  assert.deepEqual(reads, [other]);
  // An open doc is read from the editor, not from disk; a missing one is not read.
  assert.match(linkHover(guide, on(guide, 9), file, (uri) => (uri === pathToFileURL(other).href ? '[{ "type": "h2", "text": "A" }]' : undefined), io).contents.value, /^\*\*A\*\* \(heading, level 2\)/);
  assert.equal(linkHover(guide, on(guide, 9), path.join(dir, 'sub', 'guide.json'), () => undefined, io), null);
  assert.equal(reads.length, 1);
  // A doc over the size limit is not read.
  assert.equal(linkHover(guide, on(guide, 9), file, () => undefined, { size: () => 64 * 1024 * 1024, read: () => assert.fail('read') }), null);
});

test('lsp hover on #nowhere says no such heading and names the closest anchor', () => {
  assert.equal(linkHover(guide, on(guide, 10), null).contents.value, 'no such heading: `#nowhere`; the closest is `#somewhere`');
});

test('lsp offers Insert contents for a doc with headings and no toc, and Refresh contents for a stale toc, each edit what toc --write writes', async () => {
  const uri = 'file:///tmp/portable-doc-lsp-toc/guide.json';
  const ask = (text, only) => contentsActions(text, { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, context: { diagnostics: [], ...(only ? { only } : {}) } });

  const insert = ask(guide);
  assert.deepEqual(insert.map((a) => [a.title, a.kind]), [['Insert contents', 'source']]);
  const inserted = applied(guide, insert[0], uri);
  assert.equal(inserted, await tocWrite(guide));
  assert.deepEqual(JSON.parse(inserted).blocks[1].type, 'toc', 'after the first heading, as toc does');

  const stale = inserted.replace('"text": "Somewhere"', '"text": "Elsewhere"');
  const refresh = ask(stale);
  assert.deepEqual(refresh.map((a) => [a.title, a.kind]), [['Refresh contents', 'source']]);
  assert.equal(applied(stale, refresh[0], uri), await tocWrite(stale));

  assert.deepEqual(ask(inserted), [], 'a toc in step gets nothing');
  assert.deepEqual(ask('{ "blocks": [{ "type": "paragraph", "text": "No headings." }] }'), [], 'no headings, no contents');
  assert.deepEqual(ask(guide, ['quickfix']), [], 'only source actions');
  assert.equal(ask(guide, ['source']).length, 1);
});

test('lsp hover reads another doc only inside the workspace folder: not ../ out of it, not a symlink out', { skip: process.platform === 'win32' }, () => {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-hover-out-')));
  const docs = path.join(top, 'docs');
  fs.mkdirSync(docs);
  fs.writeFileSync(path.join(top, 'secret.json'), JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'A' }] }));
  fs.symlinkSync(path.join(top, 'secret.json'), path.join(docs, 'other.json'));
  const file = path.join(docs, 'guide.json');
  // ./other.json is a symlink out of the workspace folder: not read.
  assert.equal(linkHover(guide, on(guide, 9), file, () => undefined, undefined, [docs]), null);
  // ../secret.json from a doc in the workspace folder: not read; with the folder above as the workspace it is.
  const climbing = guide.replace('./other.json#a', '../secret.json#a');
  assert.equal(linkHover(climbing, on(climbing, 9), file, () => undefined, undefined, [docs]), null);
  assert.match(linkHover(climbing, on(climbing, 9), file, () => undefined, undefined, [top]).contents.value, /^\*\*A\*\* \(heading, level 2\)/);
});
