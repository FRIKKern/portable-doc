import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask, and next(predicate) for the next message it sends that matches. */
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
  const next = (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle()));
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return next((m) => m.id === n);
    },
    next,
    exited,
  };
}

const heading = (text, level = 2) => `{ "type": "heading", "level": ${level}, "text": "${text}" }`;
const para = (text) => `{ "type": "paragraph", "text": "${text}" }`;
const doc = (...blocks) => `{\n  "blocks": [\n    ${blocks.join(',\n    ')}\n  ]\n}\n`;

test('lsp finds headings across the folder with workspace/symbol and puts each section\'s words above its heading', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-symbols-')));
  const lsp = client();
  try {
    const guide = doc(para('Read this first.'), heading('Install'), para('Run the installer and wait for it to finish.'), heading('Setup steps', 3), para('Pick a folder.'), heading('Usage'), para('Open a doc.'));
    fs.writeFileSync(path.join(dir, 'guide.json'), guide);
    fs.mkdirSync(path.join(dir, 'tools'));
    fs.writeFileSync(path.join(dir, 'tools', 'cli.json'), doc(heading('Usage'), para('Type a command.'), heading('Ïnstallation'), para('One line.')));
    fs.writeFileSync(path.join(dir, 'faq.json'), doc(heading('Questions'), para('Ask away.')));
    const uri = (name) => pathToFileURL(path.join(dir, name)).href;

    const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: { workspace: { codeLens: { refreshSupport: true } } } });
    assert.equal(init.result.capabilities.workspaceSymbolProvider, true);
    assert.deepEqual(init.result.capabilities.codeLensProvider, { resolveProvider: false });
    lsp.send({ method: 'initialized', params: {} });

    // "instal" matches Install and Ïnstallation, case and accents folded; each with its file and line.
    const found = (await lsp.ask('workspace/symbol', { query: 'instal' })).result;
    assert.deepEqual(
      found.map((s) => [s.name, s.location.uri, s.location.range.start.line, s.containerName]),
      [
        ['Install', uri('guide.json'), 3, 'guide.json'],
        ['Ïnstallation', uri('tools/cli.json'), 4, 'tools/cli.json'],
      ],
    );

    // Code lenses: one per top-level heading, with the words stats --sections --json counts.
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('guide.json'), languageId: 'json', version: 1, text: guide } } });
    await lsp.next((m) => m.method === 'workspace/codeLens/refresh');
    const lenses = (await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('guide.json') } })).result;
    const stats = spawnSync(process.execPath, [BIN, 'stats', '--sections', '--json', path.join(dir, 'guide.json')], { encoding: 'utf8' });
    assert.equal(stats.status, 0, stats.stderr);
    const sections = JSON.parse(stats.stdout).sections.filter((s) => s.heading !== null);
    assert.deepEqual(
      lenses.map((l) => [l.range.start.line, l.command.title]),
      sections.map((s, i) => [[3, 7][i], `${s.words} word${s.words === 1 ? '' : 's'} · ${s.minutes} min`]),
    );
    assert.equal(lenses.length, 2);

    // A doc changed on disk with no watch event is not read again; the edited open doc is.
    fs.writeFileSync(path.join(dir, 'tools', 'cli.json'), doc(heading('Usage'), heading('Install again')));
    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: uri('guide.json'), version: 2 }, contentChanges: [{ text: doc(heading('Getting started'), heading('Install the app')) }] } });
    const after = (await lsp.ask('workspace/symbol', { query: 'INSTAL' })).result;
    assert.deepEqual(
      after.map((s) => [s.name, s.location.range.start.line]),
      [
        ['Install the app', 3],
        ['Ïnstallation', 4],
      ],
    );

    // The watch event reads that file again, and a deleted doc leaves the index.
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: uri('tools/cli.json'), type: 2 }, { uri: uri('faq.json'), type: 3 }] } });
    const watched = (await lsp.ask('workspace/symbol', { query: '' })).result;
    assert.deepEqual(watched.map((s) => s.name), ['Getting started', 'Install the app', 'Usage', 'Install again']);

    await lsp.ask('shutdown', null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
