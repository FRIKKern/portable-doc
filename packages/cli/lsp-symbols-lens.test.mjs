// portable-doc lsp: workspace/symbol finds headings across the folder from an index built once and kept per file;
// textDocument/codeLens puts each top-level section's words and reading time above its heading, as stats --sections counts them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';
import { MAX_SYMBOLS, workspaceSymbols } from './lsp-workspace-symbols.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask(method, params) for its reply, next(match) for the next message that matches. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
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
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const next = (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle()));
  let id = 0;
  return {
    send,
    next,
    ask(method, params) {
      const n = ++id;
      send({ id: n, method, params });
      return next((m) => m.id === n && m.method === undefined);
    },
    exited,
    kill: () => child.kill(),
  };
}

const heading = (text, level = 2) => `{ "type": "heading", "level": ${level}, "text": "${text}" }`;
const para = (words) => `{ "type": "paragraph", "text": "${words}" }`;
// One block a line from line 2, so block N sits on line N + 2.
const doc = (...blocks) => `{\n  "blocks": [\n    ${blocks.join(',\n    ')}\n  ]\n}\n`;
const GUIDE = doc(para('Read this first.'), heading('Install'), para('Run the installer and wait for it to finish.'), heading('Use'), para('Open it.'), heading('Flags', 3), para('Pass --help.'));
const TOOLS = doc(heading('Install the tools'), para('Fetch them.'));
const NOTES = doc(heading('Café hours'), para('Open at noon.'));

test('lsp finds headings across the folder, folded as search folds them, and lenses each top-level section with stats --sections words', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-symbols-')));
  const lsp = client();
  try {
    fs.writeFileSync(path.join(dir, 'guide.json'), GUIDE);
    fs.writeFileSync(path.join(dir, 'tools.json'), TOOLS);
    fs.writeFileSync(path.join(dir, 'notes.json'), NOTES);
    const uri = (name) => pathToFileURL(path.join(dir, name)).href;
    const found = async (query) => (await lsp.ask('workspace/symbol', { query })).result.map((s) => [s.name, s.location.uri, s.location.range.start.line, s.containerName]).sort();

    const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: { workspace: { codeLens: { refreshSupport: true } } } });
    assert.equal(init.result.capabilities.workspaceSymbolProvider, true);
    assert.deepEqual(init.result.capabilities.codeLensProvider, { resolveProvider: false });
    lsp.send({ method: 'initialized', params: {} });

    // "instal" finds the Install headings of two docs, each with its file and line; case and accents fold.
    assert.deepEqual(await found('instal'), [
      ['Install the tools', uri('tools.json'), 2, 'tools.json'],
      ['Install', uri('guide.json'), 3, 'guide.json'],
    ]);
    assert.deepEqual(await found('CAFE'), [['Café hours', uri('notes.json'), 2, 'notes.json']]);
    assert.deepEqual(await found('nothing like it'), []);

    // Folder health at the top, then a lens per top-level heading (the h3 is inside Use's section), with stats --sections' words and minutes.
    const refreshed = (m) => m.method === 'workspace/codeLens/refresh';
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('guide.json'), languageId: 'json', version: 1, text: GUIDE } } });
    lsp.send({ id: (await lsp.next(refreshed)).id, result: null });
    const stats = JSON.parse(execFileSync(process.execPath, [BIN, 'stats', path.join(dir, 'guide.json'), '--sections', '--json'], { encoding: 'utf8' }));
    const sections = (stats.sections ?? stats.docs[0].sections).filter((s) => s.heading !== null);
    assert.deepEqual(sections.map((s) => s.heading), ['Install', 'Use']);
    const lenses = (await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('guide.json') } })).result;
    assert.deepEqual(
      lenses.filter((l) => !/ problems?$|backlinks?$/.test(l.command.title)).map((l) => [l.range.start.line, l.command.title]),
      [
        [0, 'Folder health'],
        [3, `${sections[0].words} words · ${sections[0].minutes} min`],
        [5, `${sections[1].words} words · ${sections[1].minutes} min`],
      ],
    );

    // tools.json changes on disk with no word to the server: an edit of guide.json updates guide's symbols only,
    // so tools.json's entry is the one indexed before, not read again.
    fs.writeFileSync(path.join(dir, 'tools.json'), doc(heading('Install everything'), para('Fetch them all.')));
    const edited = doc(heading('Setup'), para('Run the installer, then restart the machine before you open it.'));
    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: uri('guide.json'), version: 2 }, contentChanges: [{ text: edited }] } });
    // The lenses are refreshed with the diagnostics.
    lsp.send({ id: (await lsp.next(refreshed)).id, result: null });
    assert.deepEqual(await found('instal'), [['Install the tools', uri('tools.json'), 2, 'tools.json']]);
    assert.deepEqual(await found('setup'), [['Setup', uri('guide.json'), 2, 'guide.json']]);
    const after = (await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('guide.json') } })).result;
    assert.deepEqual(after.filter((l) => !/ problems?$|backlinks?$/.test(l.command.title)).map((l) => [l.range.start.line, l.command.title]), [[0, 'Folder health'], [2, '12 words · 1 min']]);

    // Told of the change, the server reads that one file again; a deleted doc leaves the index.
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: uri('tools.json'), type: 2 }] } });
    assert.deepEqual(await found('instal'), [['Install everything', uri('tools.json'), 2, 'tools.json']]);
    fs.rmSync(path.join(dir, 'notes.json'));
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: uri('notes.json'), type: 3 }] } });
    assert.deepEqual(await found('cafe'), []);

    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('workspace/symbol gives at most MAX_SYMBOLS headings, and an open doc counts with its live text', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-symbols-cap-')));
  try {
    const many = Array.from({ length: MAX_SYMBOLS + 50 }, (_, i) => heading(`Part ${i}`));
    fs.writeFileSync(path.join(dir, 'long.json'), doc(...many));
    fs.writeFileSync(path.join(dir, 'open.json'), doc(heading('On disk')));
    const open = pathToFileURL(path.join(dir, 'open.json')).href;
    const index = workspaceSymbols((uri) => (uri === open ? doc(heading('Typed part')) : undefined));
    index.start([dir]);
    assert.equal((await index.query({ query: 'part' })).length, MAX_SYMBOLS);
    assert.deepEqual((await index.query({ query: 'typed' })).map((s) => s.location.uri), [open]);
    assert.deepEqual(await index.query({ query: 'on disk' }), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
