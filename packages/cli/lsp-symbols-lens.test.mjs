import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { codeLenses } from './lsp-lens.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask and its exit. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => waiting.get(m.id)?.(m)));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  let id = 0;
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      const answer = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return answer;
    },
    exited,
  };
}

const para = (words) => `    { "type": "paragraph", "text": "${words}" }`;
const heading = (level, text) => `    { "type": "heading", "level": ${level}, "text": "${text}" }`;
const docText = (blocks) => ['{', '  "blocks": [', blocks.join(',\n'), '  ]', '}'].join('\n');
// The line of a block: two lines of opening, then one per block.
const lineOf = (n) => 2 + n;

const guide = docText([para('A short intro to the tool'), heading(1, 'Install'), para('Run the installer and wait for it to finish'), heading(2, 'On a laptop'), para('Plug it in first'), heading(1, 'Use it'), para('Open a doc')]);
const linux = docText([heading(1, 'Ínstall on Linux'), para('Use the package')]);
const notes = docText([heading(1, 'Overview'), para('Nothing to set up here')]);

function workspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-symbols-'));
  fs.mkdirSync(path.join(dir, 'more'));
  fs.writeFileSync(path.join(dir, 'guide.json'), guide);
  fs.writeFileSync(path.join(dir, 'more', 'linux.json'), linux);
  fs.writeFileSync(path.join(dir, 'notes.json'), notes);
  return dir;
}
const named = (symbols) => symbols.map((s) => [s.name, s.containerName, s.location.range.start.line]).sort((a, b) => (a[1] < b[1] ? -1 : 1));

test('lsp workspace symbols find headings across the folder, folded, and follow edits without reading the other docs again', async () => {
  const dir = workspace();
  const uri = (f) => pathToFileURL(path.join(dir, f)).href;
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: { textDocument: { diagnostic: {} }, workspace: { diagnostics: {} } } });
  assert.equal(init.result.capabilities.workspaceSymbolProvider, true);
  assert.ok(init.result.capabilities.codeLensProvider);
  lsp.send({ method: 'initialized', params: {} });

  const found = (await lsp.ask('workspace/symbol', { query: 'instal' })).result;
  assert.deepEqual(named(found), [
    ['Install', 'guide.json', lineOf(1)],
    ['Ínstall on Linux', 'more/linux.json', lineOf(0)],
  ]);
  assert.equal(found[0].location.uri.startsWith(pathToFileURL(dir).href), true);
  assert.deepEqual(named((await lsp.ask('workspace/symbol', { query: 'LAPTOP' })).result), [['On a laptop', 'guide.json', lineOf(3)]], 'nested headings count and case does not');

  // notes.json changes on disk with no word to the server: an edit to guide.json must not read it again.
  fs.writeFileSync(path.join(dir, 'notes.json'), docText([heading(1, 'Install notes')]));
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('guide.json'), languageId: 'json', version: 1, text: guide } } });
  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: uri('guide.json'), version: 2 }, contentChanges: [{ text: guide.replace('"Install"', '"Set up"') }] } });
  assert.deepEqual(named((await lsp.ask('workspace/symbol', { query: 'instal' })).result), [['Ínstall on Linux', 'more/linux.json', lineOf(0)]]);
  assert.deepEqual(named((await lsp.ask('workspace/symbol', { query: 'set up' })).result), [['Set up', 'guide.json', lineOf(1)]]);
  assert.deepEqual(named((await lsp.ask('workspace/symbol', { query: 'overview' })).result), [['Overview', 'notes.json', lineOf(0)]], 'notes.json was not read again');

  // Told of the change, the server reads that one file.
  lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: uri('notes.json'), type: 2 }] } });
  assert.deepEqual(named((await lsp.ask('workspace/symbol', { query: 'instal' })).result), [
    ['Ínstall on Linux', 'more/linux.json', lineOf(0)],
    ['Install notes', 'notes.json', lineOf(0)],
  ]);

  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('lsp code lenses show each top-level section words and minutes as stats --sections counts them', async () => {
  const dir = workspace();
  const file = path.join(dir, 'guide.json');
  const sections = JSON.parse(execFileSync(process.execPath, [BIN, 'stats', file, '--sections', '--json', '--no-config'], { encoding: 'utf8' })).sections.filter((s) => s.heading !== null);
  assert.equal(sections.length, 2);

  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  lsp.send({ method: 'initialized', params: {} });
  const uri = pathToFileURL(file).href;
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: guide } } });
  const lenses = (await lsp.ask('textDocument/codeLens', { textDocument: { uri } })).result;
  assert.deepEqual(
    lenses.map((l) => [l.range.start.line, l.command.title]),
    [
      [lineOf(1), `${sections[0].words} words · ${sections[0].minutes} min`],
      [lineOf(5), `${sections[1].words} words · ${sections[1].minutes} min`],
    ],
  );
  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('a doc with no heading or bad JSON gets no lens, and one word is one word', () => {
  assert.deepEqual(codeLenses(docText([para('Just text')])), []);
  assert.deepEqual(codeLenses('{ "blocks": ['), []);
  assert.deepEqual(
    codeLenses(docText([heading(2, 'Hi')])).map((l) => l.command.title),
    ['1 word · 1 min'],
  );
});
