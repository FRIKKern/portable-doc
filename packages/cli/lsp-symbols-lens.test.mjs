import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { codeLenses } from './lsp-lens.js';
import { headingsOf } from './lsp-workspace-symbols.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask and close. */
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
    kill: () => child.kill(),
    exited,
  };
}

const heading = (level, text) => `    { "type": "heading", "level": ${level}, "text": "${text}" }`;
const para = (text) => `    { "type": "paragraph", "text": "${text}" }`;
const docText = (rows) => ['{', '  "blocks": [', rows.join(',\n'), '  ]', '}', ''].join('\n');
const lineOf = (text, needle) => text.split('\n').findIndex((l) => l.includes(needle));

const guide = docText([para('A short intro.'), heading(2, 'Install'), para('Run the installer and wait for it to finish.'), heading(3, 'On Linux'), para('Use the package.'), heading(2, 'Use'), para('Open a doc.')]);
const notes = docText([heading(1, 'Notes'), heading(2, 'Ïnstall on a server'), para('Copy the files.')]);
const other = docText([heading(1, 'Overview'), para('Nothing to set up here.')]);

test('lsp workspace symbols find headings across the folder, folded; code lenses give each section its words', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-symbols-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = (name) => path.join(dir, name);
  fs.writeFileSync(file('guide.json'), guide);
  fs.mkdirSync(file('more'));
  fs.writeFileSync(file('more/notes.json'), notes);
  fs.writeFileSync(file('other.json'), other);
  const uri = (name) => pathToFileURL(file(name)).href;

  const lsp = client();
  t.after(() => lsp.kill());
  const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  assert.equal(init.result.capabilities.workspaceSymbolProvider, true);
  assert.deepEqual(init.result.capabilities.codeLensProvider, { resolveProvider: false });
  lsp.send({ method: 'initialized', params: {} });

  // "instal" matches Install and, accents folded, Ïnstall; each at its file and line.
  const found = (await lsp.ask('workspace/symbol', { query: 'instal' })).result;
  const at = (s) => [s.location.uri, s.location.range.start.line, s.name];
  assert.deepEqual(found.map(at).sort(), [
    [uri('guide.json'), lineOf(guide, '"Install"'), 'Install'],
    [uri('more/notes.json'), lineOf(notes, 'Ïnstall'), 'Ïnstall on a server'],
  ]);
  assert.equal(found.find((s) => s.name === 'Ïnstall on a server').containerName, 'Notes');

  // One lens per top-level heading, with stats --sections' words and minutes.
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('guide.json'), languageId: 'json', version: 1, text: guide } } });
  const lenses = (await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('guide.json') } })).result;
  const stats = spawnSync(process.execPath, [BIN, 'stats', '--sections', '--json', '--no-config', file('guide.json')], { encoding: 'utf8' });
  assert.equal(stats.status, 0, stats.stderr);
  const parsed = JSON.parse(stats.stdout);
  const sections = (parsed.docs?.[0] ?? parsed).sections.filter((s) => s.heading !== null);
  assert.equal(sections.length, 2);
  assert.deepEqual(
    lenses.map((l) => [l.range.start.line, l.command.title]),
    sections.map((s) => [lineOf(guide, `"${s.heading}"`), `${s.words} words · ${s.minutes} min`]),
  );

  // An edit updates that doc's headings; a file changed on disk with no notice is not read again.
  fs.writeFileSync(file('other.json'), docText([heading(1, 'Install again')]));
  const edited = guide.replace('"Install"', '"Set up"');
  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: uri('guide.json'), version: 2 }, contentChanges: [{ text: edited }] } });
  const after = (await lsp.ask('workspace/symbol', { query: 'INSTAL' })).result;
  assert.deepEqual(after.map((s) => s.location.uri), [uri('more/notes.json')]);
  const setUp = (await lsp.ask('workspace/symbol', { query: 'set up' })).result;
  assert.deepEqual(setUp.map(at), [[uri('guide.json'), lineOf(edited, '"Set up"'), 'Set up']]);

  // The disk change, once told, is read.
  lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: uri('other.json'), type: 2 }] } });
  const told = (await lsp.ask('workspace/symbol', { query: 'instal' })).result;
  assert.deepEqual(told.map((s) => s.location.uri).sort(), [uri('more/notes.json'), uri('other.json')].sort());

  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('headings and lenses of a doc that is a bare blocks array, and of text that is not a doc', () => {
  const bare = `[\n${heading(1, 'One')},\n${para('two words')},\n${heading(1, 'Two')}\n]`;
  assert.deepEqual(headingsOf(bare).map((h) => [h.name, h.key, h.range.start.line]), [['One', 'one', 1], ['Two', 'two', 3]]);
  assert.deepEqual(codeLenses(bare).map((l) => l.range.start.line), [1, 3]);
  assert.deepEqual(codeLenses('{ not json'), []);
  assert.deepEqual(headingsOf('{"name": "a package"}'), []);
});
