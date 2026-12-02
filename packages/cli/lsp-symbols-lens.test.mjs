import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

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

const heading = (level, text) => `{ "type": "heading", "level": ${level}, "text": "${text}" }`;
const para = (text) => `{ "type": "paragraph", "text": "${text}" }`;
const doc = (...blocks) => `{\n  "blocks": [\n    ${blocks.join(',\n    ')}\n  ]\n}\n`;
// The line of the block that holds `words`, as the doc is written above: two lines of opening, one block per line.
const lineOf = (text, words) => text.split('\n').findIndex((l) => l.includes(words));

test('lsp finds headings across the folder, counts each section in a lens, and an edit updates only its own doc', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-sym-')));
  const docs = {
    'guide.json': doc(para('A short intro'), heading(1, 'Install'), para('Run the installer and wait for it to finish'), heading(2, 'Uninstall later'), heading(1, 'Use'), para('Open it')),
    'notes.json': doc(heading(2, 'Ïnstallation notes'), para('Keep the keys dry')),
    'other.json': doc(heading(1, 'Moorings'), para('Boats leave at noon')),
  };
  for (const [name, text] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), text);
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const lsp = client();
  try {
    const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    assert.equal(init.result.capabilities.workspaceSymbolProvider, true);
    assert.deepEqual(init.result.capabilities.codeLensProvider, { resolveProvider: false });
    lsp.send({ method: 'initialized', params: {} });

    // Case and accents folded: "instal" finds Install, Uninstall later and Ïnstallation notes, in two docs; none in the third.
    const found = (await lsp.ask('workspace/symbol', { query: 'INSTAL' })).result;
    const rows = (list) => list.map((s) => [s.name, path.basename(fileURLToPath(s.location.uri)), s.location.range.start.line]).sort((a, b) => (a.join() < b.join() ? -1 : 1));
    assert.deepEqual(rows(found), [
      ['Install', 'guide.json', lineOf(docs['guide.json'], '"Install"')],
      ['Uninstall later', 'guide.json', lineOf(docs['guide.json'], 'Uninstall later')],
      ['Ïnstallation notes', 'notes.json', lineOf(docs['notes.json'], 'Ïnstallation')],
    ]);
    assert.ok(found.every((s) => s.kind === 15 && s.containerName.endsWith('.json')));

    // One lens per top-level heading, with the words and minutes stats --sections --json gives.
    const sections = JSON.parse(spawnSync(process.execPath, [BIN, 'stats', path.join(dir, 'guide.json'), '--sections', '--json'], { encoding: 'utf8' }).stdout).sections;
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('guide.json'), languageId: 'json', version: 1, text: docs['guide.json'] } } });
    const lenses = (await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('guide.json') } })).result;
    const headed = sections.filter((s) => s.heading !== null);
    assert.equal(headed.length, 2, 'the intro has no heading to sit above');
    assert.deepEqual(
      lenses.map((l) => [l.range.start.line, l.command.title]),
      headed.map((s) => [lineOf(docs['guide.json'], `"${s.heading}"`), `${s.words} ${s.words === 1 ? 'word' : 'words'} · ${s.minutes} min`]),
    );

    // other.json changes on disk with no notice; an edit to guide.json updates guide.json's headings only.
    fs.writeFileSync(path.join(dir, 'other.json'), doc(heading(1, 'Installed quietly')));
    const edited = doc(heading(1, 'Setup'), para('Nothing to install here'));
    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: uri('guide.json'), version: 2 }, contentChanges: [{ text: edited }] } });
    assert.deepEqual(rows((await lsp.ask('workspace/symbol', { query: 'instal' })).result), [['Ïnstallation notes', 'notes.json', 2]], 'other.json was not read again');
    assert.deepEqual(rows((await lsp.ask('workspace/symbol', { query: 'setup' })).result), [['Setup', 'guide.json', 2]]);
    const lens = (await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('guide.json') } })).result;
    assert.deepEqual(lens.map((l) => l.command.title), ['5 words · 1 min']);

    // Told of the change on disk, it reads that one file.
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: uri('other.json'), type: 2 }] } });
    assert.deepEqual(rows((await lsp.ask('workspace/symbol', { query: 'quietly' })).result), [['Installed quietly', 'other.json', 2]]);

    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
