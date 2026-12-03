import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask, next(predicate) for the next message it sends that matches, and its exit. */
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

// One block a line, so block N of the doc is on line N + 2.
const doc = (...blocks) => `{\n  "blocks": [\n    ${blocks.join(',\n    ')}\n  ]\n}\n`;
const heading = (level, text) => JSON.stringify({ type: 'heading', level, text });
const para = (text) => JSON.stringify({ type: 'paragraph', text });

test('lsp workspace/symbol finds headings across the folder, folded; codeLens gives each section\'s words and minutes as stats --sections; an edit reads only its doc again', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-symbols-')));
  const lsp = client();
  try {
    const guide = doc(heading(1, 'Install'), para('Run the installer and wait for it to finish before you start.'), heading(1, 'Usage'), para('Open a doc.'));
    fs.writeFileSync(path.join(dir, 'guide.json'), guide);
    fs.mkdirSync(path.join(dir, 'more'));
    fs.writeFileSync(path.join(dir, 'more', 'offline.json'), doc(para('Intro.'), heading(2, 'Ínstalling offline'), para('Copy the files.')));
    fs.writeFileSync(path.join(dir, 'usage.json'), doc(heading(1, 'Usage'), para('Nothing to set up here.')));
    const uri = (name) => pathToFileURL(path.join(dir, name)).href;
    const found = async (query) => (await lsp.ask('workspace/symbol', { query })).result.map((s) => [s.containerName, s.name, s.location.uri === uri(s.containerName), s.location.range.start.line]);

    const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: { workspace: { codeLens: { refreshSupport: true } } } });
    assert.equal(init.result.capabilities.workspaceSymbolProvider, true);
    assert.deepEqual(init.result.capabilities.codeLensProvider, { resolveProvider: false });
    lsp.send({ method: 'initialized', params: {} });

    // Case and accents folded: "instal" finds Install and Ínstalling, each in its file at its heading's line, in file order.
    assert.deepEqual(await found('instal'), [['guide.json', 'Install', true, 2], [path.join('more', 'offline.json'), 'Ínstalling offline', true, 3]]);

    // One lens per top-level heading, with the words and minutes stats --sections --json counts.
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('guide.json'), languageId: 'json', version: 1, text: guide } } });
    const refresh = (m) => m.method === 'workspace/codeLens/refresh';
    await lsp.next(refresh);
    const stats = JSON.parse(execFileSync(process.execPath, [BIN, 'stats', '--sections', '--json', path.join(dir, 'guide.json')], { encoding: 'utf8' }));
    const sections = (stats.sections ?? stats.docs[0].sections).filter((s) => s.heading !== null);
    const lenses = (await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('guide.json') } })).result;
    assert.deepEqual(
      lenses.map((l) => [l.range.start.line, l.command.title]),
      sections.map((s, i) => [[2, 4][i], `${s.words} ${s.words === 1 ? 'word' : 'words'} · ${s.minutes} min`]),
    );
    assert.equal(lenses.length, 2);

    // usage.json changes on disk unannounced, then guide.json is edited: only guide.json is read again.
    fs.writeFileSync(path.join(dir, 'usage.json'), doc(heading(1, 'Install quietly')));
    const edited = guide.replace('"Usage"', '"Install again"');
    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: uri('guide.json'), version: 2 }, contentChanges: [{ text: edited }] } });
    await lsp.next(refresh);
    assert.deepEqual(await found('INSTALL'), [['guide.json', 'Install', true, 2], ['guide.json', 'Install again', true, 4], [path.join('more', 'offline.json'), 'Ínstalling offline', true, 3]]);

    // Once the watcher reports it, usage.json is read again; a deleted doc drops out.
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: uri('usage.json'), type: 2 }, { uri: uri('more/offline.json'), type: 3 }] } });
    assert.deepEqual(await found('install'), [['guide.json', 'Install', true, 2], ['guide.json', 'Install again', true, 4], ['usage.json', 'Install quietly', true, 2]]);

    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
