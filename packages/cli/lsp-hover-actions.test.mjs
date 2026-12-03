import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer, server } from './lsp-core.js';
import { linkHover, readDoc } from './lsp-link-hover.js';
import { lineStarts, offsetAt } from './lsp-text.js';
import { tocActions } from './lsp-toc-actions.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const para = (href) => `    { "type": "paragraph", "content": [{ "type": "text", "value": "go", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Setup" },',
  '    { "type": "paragraph", "text": "Install the tool first, then run it once." },',
  '    { "type": "heading", "level": 2, "text": "Use" },',
  `${para('#setup')},`,
  `${para('./other.json#a')},`,
  `${para('#nowhere')},`,
  `${para('./missing.json#a')},`,
  '    { "type": "paragraph", "id": "where", "text": "Somewhere else" }',
  '  ]',
  '}',
];
const text = rows.join('\n');
// The position inside the link string on `line`.
const on = (line) => ({ line, character: rows[line].indexOf('"href"') + 10 });

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-hover-'));
  fs.writeFileSync(path.join(dir, 'other.json'), '{ "blocks": [{ "type": "heading", "level": 3, "text": "A" }, { "type": "paragraph", "text": "Words under A." }] }\n');
  return dir;
}

/** `text` with a WorkspaceEdit's changes to `uri` applied. */
function applied(text, edit, uri) {
  const starts = lineStarts(text);
  const edits = edit.changes[uri].map((e) => ({ from: offsetAt(text, starts, e.range.start), to: offsetAt(text, starts, e.range.end), newText: e.newText }));
  for (const e of edits.sort((a, b) => b.from - a.from)) text = text.slice(0, e.from) + e.newText + text.slice(e.to);
  return text;
}

test('lsp hover on a #link shows its heading, level and first words; on #nowhere, no such heading and the closest name', () => {
  const file = path.join(folder(), 'guide.json');
  const setup = linkHover(text, on(5), file);
  assert.match(setup.contents.value, /^\*\*Setup\*\* · heading level 2\n\nInstall the tool first, then run it once\.$/);
  assert.equal(setup.range.start.line, 5);
  const nowhere = linkHover(text, on(7), file);
  assert.match(nowhere.contents.value, /^no such heading or block id \\#nowhere; the closest is \\#where$/);
  assert.equal(linkHover(text, { line: 3, character: 30 }, file), null, 'off a link: no link hover');
});

test('lsp hover on ./other.json#a reads other.json once; a missing file is not read past its lookup', () => {
  const dir = folder();
  const file = path.join(dir, 'guide.json');
  const reads = [];
  const read = (p) => (reads.push(p), readDoc(p));
  const other = linkHover(text, on(6), file, read);
  assert.match(other.contents.value, /^\*\*A\*\* · heading level 3\n\nWords under A\.\n\nin \.\/other\.json$/);
  assert.deepEqual(reads, [path.join(dir, 'other.json')]);
  assert.equal(linkHover(text, on(8), file, read), null);
  assert.equal(reads.length, 2);
  assert.equal(linkHover(text, on(6), null, read), null, 'a doc with no file reads no other file');
  assert.equal(reads.length, 2);
});

const tocDoc = (toc) =>
  [
    '{',
    '  "blocks": [',
    '    { "type": "heading", "level": 1, "text": "Guide" },',
    ...(toc ? [`    ${toc},`] : []),
    '    { "type": "heading", "level": 2, "text": "Install" }',
    '  ]',
    '}',
  ].join('\n');

/** The doc toc --write leaves in a file holding `text`. */
function tocWrite(text) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-toc-')), 'doc.json');
  fs.writeFileSync(file, text);
  execFileSync(process.execPath, [BIN, 'toc', file, '--write'], { stdio: 'pipe' });
  return fs.readFileSync(file, 'utf8');
}

test('lsp offers Refresh contents on a stale toc and Insert contents on a doc with none, each edit equal to toc --write', () => {
  const uri = 'file:///docs/doc.json';
  const params = { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, context: { diagnostics: [] } };
  const stale = tocDoc('{ "type": "toc", "items": [{ "text": "Old", "level": 2, "anchor": "old" }] }');
  const [refresh, ...more] = tocActions(stale, params);
  assert.deepEqual([refresh.title, refresh.kind, more], ['Refresh contents', 'source', []]);
  assert.equal(applied(stale, refresh.edit, uri), tocWrite(stale));

  const bare = tocDoc(null);
  const [insert] = tocActions(bare, params);
  assert.equal(insert.title, 'Insert contents');
  assert.equal(applied(bare, insert.edit, uri), tocWrite(bare));

  const current = applied(stale, refresh.edit, uri);
  assert.deepEqual(tocActions(current, params), [], 'an up-to-date toc gets no action');
  assert.deepEqual(tocActions('{ "blocks": [{ "type": "paragraph", "text": "No headings" }] }', params), [], 'no headings: no Insert contents');
  assert.deepEqual(tocActions(stale, { ...params, context: { diagnostics: [], only: ['quickfix'] } }), [], 'kept only when source actions are asked for');
});

test('the lsp server answers hover on a link and lists Refresh contents among its code actions', async () => {
  const dir = folder();
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const replies = new Map();
  const lsp = server((out) => framer((m) => replies.set(m.id, m))(Buffer.from(out)), '0.0.0');
  const ask = (id, method, params) => (lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', id, method, params }))), replies.get(id));
  ask(1, 'initialize', { processId: null, rootUri: null, capabilities: {} });
  lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } })));
  assert.match(ask(2, 'textDocument/hover', { textDocument: { uri }, position: on(6) }).result.contents.value, /^\*\*A\*\*/);
  const stale = tocDoc('{ "type": "toc", "items": [] }');
  lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: stale }] } })));
  const actions = ask(3, 'textDocument/codeAction', { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, context: { diagnostics: [] } }).result;
  assert.deepEqual(actions.filter((a) => a.title.endsWith('contents')).map((a) => a.title), ['Refresh contents']);
  lsp.end();
});
