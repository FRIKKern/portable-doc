import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child over stdio: ask(method, params) gives the response, note(method, params) sends a notification. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => m.id !== undefined && waiting.has(m.id) && waiting.get(m.id)(m)));
  let id = 0;
  return {
    ask(method, params) {
      const n = ++id;
      const answer = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return answer;
    },
    note: (method, params) => child.stdin.write(frame({ jsonrpc: '2.0', method, params })),
    async close() {
      const exited = new Promise((resolve) => child.on('exit', resolve));
      await this.ask('shutdown', null);
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'exit' }));
      assert.equal(await exited, 0);
    },
  };
}

const heading = (text, level = 2) => ({ type: 'heading', level, text });
const para = (text) => ({ type: 'paragraph', text });
// One block per line, so block N is on line N + 2.
const docText = (blocks) => `{\n  "blocks": [\n${blocks.map((b) => `    ${JSON.stringify(b)}`).join(',\n')}\n  ]\n}\n`;

test('workspace/symbol finds headings across the folder, folded, and follows edits; codeLens counts each section as stats --sections does', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-symbols-')));
  const file = (name) => path.join(dir, name);
  const uri = (name) => pathToFileURL(file(name)).href;
  const a = docText([para('Intro words here.'), heading('Install'), para('Run the installer.'), heading('Usage'), para('Open it and type.')]);
  const b = docText([heading('Guide', 1), para('Read this first.'), heading('Installing on Linux', 2), para('Use the package manager for your system.')]);
  fs.mkdirSync(file('notes'));
  fs.writeFileSync(file('a.json'), a);
  fs.writeFileSync(file('notes/b.json'), b);
  fs.writeFileSync(file('c.json'), docText([heading('Café hours'), para('Open at nine.')]));

  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  assert.equal(init.result.capabilities.workspaceSymbolProvider, true);
  assert.deepEqual(init.result.capabilities.codeLensProvider, { resolveProvider: false });

  const found = async (query) => (await lsp.ask('workspace/symbol', { query })).result.map((s) => [s.name, s.location.uri, s.containerName, s.location.range.start.line]);
  assert.deepEqual(await found('instal'), [
    ['Install', uri('a.json'), 'a.json', 3],
    ['Installing on Linux', uri('notes/b.json'), 'notes/b.json', 4],
  ]);
  // Case and accents folded both ways.
  assert.deepEqual(await found('CAFE'), [['Café hours', uri('c.json'), 'c.json', 2]]);

  // c.json changes on disk with no word from the editor: the index is not reread, so its old heading stays.
  fs.writeFileSync(file('c.json'), docText([heading('Install later')]));
  lsp.note('textDocument/didOpen', { textDocument: { uri: uri('a.json'), languageId: 'json', version: 1, text: a } });
  lsp.note('textDocument/didChange', { textDocument: { uri: uri('a.json'), version: 2 }, contentChanges: [{ text: a.replace('"Install"', '"Setup"') }] });
  assert.deepEqual(await found('instal'), [['Installing on Linux', uri('notes/b.json'), 'notes/b.json', 4]]);
  assert.deepEqual(await found('setup'), [['Setup', uri('a.json'), 'a.json', 3]]);
  assert.deepEqual(await found('café'), [['Café hours', uri('c.json'), 'c.json', 2]]);

  // Once the file watcher reports it, c.json is read again; docs come in path order.
  lsp.note('workspace/didChangeWatchedFiles', { changes: [{ uri: uri('c.json'), type: 2 }] });
  assert.deepEqual((await found('instal')).map((s) => s[2]), ['c.json', 'notes/b.json']);
  lsp.note('workspace/didChangeWatchedFiles', { changes: [{ uri: uri('c.json'), type: 3 }] });
  assert.deepEqual((await found('instal')).map((s) => s[2]), ['notes/b.json']);

  // codeLens: one lens per top-level heading, the words stats --sections --json counts.
  lsp.note('textDocument/didOpen', { textDocument: { uri: uri('notes/b.json'), languageId: 'json', version: 1, text: b } });
  const lenses = (await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('notes/b.json') } })).result;
  const stats = spawnSync(process.execPath, [BIN, 'stats', '--sections', '--json', file('notes/b.json')], { encoding: 'utf8' });
  assert.equal(stats.status, 0, stats.stderr);
  const sections = JSON.parse(stats.stdout).sections.filter((s) => s.heading !== null);
  assert.equal(sections.length, 1);
  assert.deepEqual(
    lenses.map((l) => [l.range.start.line, l.command.title]),
    sections.map((s) => [2, `${s.words} words · ${s.minutes} min`]),
  );
  // An edit changes the lenses with it: three more words in the first section.
  const lensWords = async () => (await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('a.json') } })).result.map((l) => [l.range.start.line, Number(l.command.title.split(' ')[0])]);
  const before = await lensWords();
  assert.deepEqual(before.map(([line]) => line), [3, 5]);
  lsp.note('textDocument/didChange', { textDocument: { uri: uri('a.json'), version: 3 }, contentChanges: [{ text: a.replace('Run the installer.', 'Run the installer with care today.') }] });
  assert.deepEqual(await lensWords(), [[3, before[0][1] + 3], before[1]]);

  // A file that is not open gets no lenses.
  assert.deepEqual((await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('c.json') } })).result, []);
  await lsp.close();
});
