import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask, and its exit. */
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

const heading = (level, text) => `{ "type": "heading", "level": ${level}, "text": "${text}" }`;
const para = (text) => `{ "type": "paragraph", "text": "${text}" }`;
const doc = (...blocks) => `{\n  "blocks": [\n    ${blocks.join(',\n    ')}\n  ]\n}\n`;
const lineOf = (text, needle) => text.slice(0, text.indexOf(needle)).split('\n').length - 1;

test('lsp finds headings across the workspace folder and puts a words and minutes lens above each top-level heading', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-symbols-')));
  const lsp = client();
  try {
    const guide = doc(para('Read this first.'), heading(2, 'Install'), para('Run the installer and wait for it to finish.'), heading(3, 'Requirements'), para('A computer.'), heading(2, 'Use'), para('Open it.'));
    const notes = doc(heading(1, 'Notes'), para('Some notes.'), heading(2, 'Inställing on a boat'));
    const other = doc(heading(1, 'Harbour'), para('Nothing to install here.'));
    fs.writeFileSync(path.join(dir, 'guide.json'), guide);
    fs.mkdirSync(path.join(dir, 'sub'));
    fs.writeFileSync(path.join(dir, 'sub', 'notes.json'), notes);
    fs.writeFileSync(path.join(dir, 'other.json'), other);
    const uri = (name) => pathToFileURL(path.join(dir, name)).href;

    const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    assert.equal(init.result.capabilities.workspaceSymbolProvider, true);
    assert.deepEqual(init.result.capabilities.codeLensProvider, { resolveProvider: false });
    lsp.send({ method: 'initialized', params: {} });

    // "instal" matches the Install heading of two docs, case and accents folded; a paragraph's words do not count.
    const found = (await lsp.ask('workspace/symbol', { query: 'instal' })).result;
    assert.deepEqual(
      found.map((s) => [s.name, s.location.uri, s.location.range.start.line, s.containerName]),
      [
        ['Install', uri('guide.json'), lineOf(guide, '"Install"'), 'guide.json'],
        ['Inställing on a boat', uri('sub/notes.json'), lineOf(notes, '"Inställing'), 'sub/notes.json'],
      ],
    );

    // One lens per top-level heading, its words those stats --sections --json gives; the intro gets none.
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('guide.json'), languageId: 'json', version: 1, text: guide } } });
    const lenses = (await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('guide.json') } })).result;
    const stats = JSON.parse(spawnSync(process.execPath, [BIN, 'stats', '--sections', '--json', path.join(dir, 'guide.json')], { encoding: 'utf8' }).stdout);
    const sections = (stats.sections ?? stats.docs[0].sections).filter((s) => s.heading !== null);
    assert.equal(sections.length, 2);
    assert.deepEqual(
      lenses.map((l) => [l.range.start.line, l.command.title]),
      [
        [lineOf(guide, '"Install"'), `${sections[0].words} words · ${sections[0].minutes} min`],
        [lineOf(guide, '"Use"'), `${sections[1].words} words · ${sections[1].minutes} min`],
      ],
    );

    // An edit updates that doc's symbols from its live text; another doc changed on disk unannounced is not read again.
    fs.writeFileSync(path.join(dir, 'other.json'), doc(heading(1, 'Installing nothing')));
    const edited = guide.replace('"Install"', '"Setup"');
    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: uri('guide.json'), version: 2 }, contentChanges: [{ text: edited }] } });
    const after = (await lsp.ask('workspace/symbol', { query: 'INSTAL' })).result;
    assert.deepEqual(after.map((s) => s.location.uri), [uri('sub/notes.json')]);
    assert.deepEqual((await lsp.ask('workspace/symbol', { query: 'setup' })).result.map((s) => s.location.uri), [uri('guide.json')]);

    // Once the editor reports that file changed on disk, its new heading is found.
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: uri('other.json'), type: 2 }] } });
    assert.deepEqual((await lsp.ask('workspace/symbol', { query: 'instal' })).result.map((s) => s.location.uri), [uri('other.json'), uri('sub/notes.json')]);

    await lsp.ask('shutdown', null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
