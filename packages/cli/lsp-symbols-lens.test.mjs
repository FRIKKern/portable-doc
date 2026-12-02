import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { folderIndex } from './lsp-workspace.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send(message), ask(method, params) for its answer, and its exit. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const seen = [];
  const waiting = [];
  const settle = () => {
    for (const w of [...waiting]) {
      const at = seen.findIndex(w.match);
      if (at !== -1) waiting.splice(waiting.indexOf(w), 1), w.resolve(seen.splice(at, 1)[0]);
    }
  };
  child.stdout.on('data', framer((m) => (seen.push(m), settle())));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  let id = 0;
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return new Promise((resolve) => (waiting.push({ match: (m) => m.id === n, resolve }), settle()));
    },
    exited,
  };
}

const para = (text) => `    { "type": "paragraph", "text": "${text}" },`;
const docText = (rows) => ['{', '  "blocks": [', ...rows, '    { "type": "paragraph", "text": "End." }', '  ]', '}'].join('\n');
const A = docText(['    { "type": "heading", "level": 2, "text": "Install" },', para('Run the installer on a fresh machine with care.'), '    { "type": "heading", "level": 2, "text": "Usage" },', para('Open a doc.')]);
const B = docText([para('Intro words here.'), '    { "type": "heading", "level": 1, "text": "Installation guide" },', para('Two steps.')]);
const C = docText(['    { "type": "heading", "level": 2, "text": "Reference" },', para('Every flag.')]);

/** A workspace folder of three docs and a package.json, which is no doc: { dir, uri(name) }. */
function workspace() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-symbols-')));
  fs.mkdirSync(path.join(dir, 'guides'));
  fs.writeFileSync(path.join(dir, 'a.json'), A);
  fs.writeFileSync(path.join(dir, 'guides', 'b.json'), B);
  fs.writeFileSync(path.join(dir, 'c.json'), C);
  fs.writeFileSync(path.join(dir, 'package.json'), '{ "name": "docs" }');
  return { dir, uri: (name) => pathToFileURL(path.join(dir, name)).href };
}

test('workspace/symbol finds the headings of every doc in the folder, folded; codeLens gives each top section its words as stats --sections does', async (t) => {
  const { dir, uri } = workspace();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  assert.equal(init.result.capabilities.workspaceSymbolProvider, true);
  assert.deepEqual(init.result.capabilities.codeLensProvider, { resolveProvider: false });
  lsp.send({ method: 'initialized', params: {} });

  const found = await lsp.ask('workspace/symbol', { query: 'instal' });
  assert.deepEqual(found.result.map((s) => [s.name, s.location.uri, s.location.range.start.line]), [
    ['Install', uri('a.json'), 2],
    ['Installation guide', uri('guides/b.json'), 3],
  ]);
  const accented = await lsp.ask('workspace/symbol', { query: 'RÉFÉRENCE' });
  assert.deepEqual(accented.result.map((s) => s.name), ['Reference'], 'case and accents fold as find folds them');
  assert.equal((await lsp.ask('workspace/symbol', { query: '' })).result.length, 4, 'an empty query lists every heading');

  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('a.json'), languageId: 'json', version: 1, text: A } } });
  const lenses = await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('a.json') } });
  const stats = JSON.parse(spawnSync(process.execPath, [BIN, 'stats', '--sections', '--json', path.join(dir, 'a.json')], { encoding: 'utf8' }).stdout);
  const sections = stats.sections.filter((s) => s.heading !== null);
  assert.deepEqual(lenses.result.map((l) => [l.range.start.line, l.command.title]), [
    [2, `${sections[0].words} words · ${sections[0].minutes} min`],
    [4, `${sections[1].words} words · ${sections[1].minutes} min`],
  ]);
  assert.equal(sections.length, 2);
  assert.ok(sections[0].words >= 9, 'Install and its paragraph are counted');

  // c.json changes on disk with no word to the server: an edit to a.json must not reread it.
  fs.writeFileSync(path.join(dir, 'c.json'), C.replace('"Reference"', '"Install notes"'));
  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: uri('a.json'), version: 2 }, contentChanges: [{ text: A.replace('"Install"', '"Setup"') }] } });
  const edited = await lsp.ask('workspace/symbol', { query: 'instal' });
  assert.deepEqual(edited.result.map((s) => s.name), ['Installation guide'], 'a.json is reindexed from the edit; c.json is not reread');
  assert.equal((await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('a.json') } })).result.length, 2);

  lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: uri('c.json'), type: 2 }] } });
  const watched = await lsp.ask('workspace/symbol', { query: 'instal' });
  assert.deepEqual(watched.result.map((s) => [s.name, s.location.uri]), [['Install notes', uri('c.json')], ['Installation guide', uri('guides/b.json')]]);

  lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: uri('c.json'), type: 3 }] } });
  assert.deepEqual((await lsp.ask('workspace/symbol', { query: 'instal' })).result.map((s) => s.name), ['Installation guide']);

  await lsp.ask('shutdown');
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('the folder index reads each doc once, then only the file that changed, and at most its limit of docs', (t) => {
  const { dir } = workspace();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const reads = [];
  const read = (file) => (reads.push(path.relative(dir, file)), fs.readFileSync(file, 'utf8'));
  const index = folderIndex([dir], { read });
  assert.deepEqual(reads, [], 'nothing is read before the first query');
  assert.equal(index.query('instal').length, 2);
  assert.deepEqual(reads.sort(), ['a.json', 'c.json', 'guides/b.json', 'package.json']);
  index.query('usage');
  index.update(path.join(dir, 'a.json'), A.replace('"Usage"', '"Use"'));
  assert.deepEqual(index.query('usage'), []);
  assert.equal(reads.length, 4, 'neither a query nor an edit rereads the folder');
  index.update(path.join(os.tmpdir(), 'elsewhere.json'), A);
  assert.equal(index.query('instal').length, 2, 'a file outside the folder is not indexed');

  const capped = [];
  folderIndex([dir], { read: (file) => (capped.push(file), fs.readFileSync(file, 'utf8')), maxDocs: 2 }).query('');
  assert.equal(capped.length, 2);
});
