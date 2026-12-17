import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';
import { canonicalFor, formatting } from './lsp-format.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-format/guide.json';
const BAD = 'file:///tmp/portable-doc-lsp-format/bad.json';

/** portable-doc lsp as a child: send(message), ask(method, params) for its answer, and its exit. */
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

const oneLine = '{"title":"Guide","blocks":[{"type":"heading","level":2,"text":"Setup"},{"type":"paragraph","text":"Install it."},{"type":"heading","level":2,"text":"Usage"},{"type":"paragraph","text":"Run it."}]}';
const span = (a, b, c, d) => ({ start: { line: a, character: b }, end: { line: c, character: d } });

test('lsp formats a doc as format does, folds it by block and section, and grows a selection from a value to its section', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  const caps = init.result.capabilities;
  assert.deepEqual([caps.documentFormattingProvider, caps.documentRangeFormattingProvider, caps.foldingRangeProvider, caps.selectionRangeProvider], [true, true, true, true]);
  lsp.send({ method: 'initialized', params: {} });
  const open = (uri, text, version = 1) => lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version, text } } });
  open(URI, oneLine);
  open(BAD, '{"blocks": [{"type": "paragraph",');

  const formatted = spawnSync(process.execPath, [BIN, 'format'], { input: oneLine, encoding: 'utf8' });
  assert.equal(formatted.status, 0, formatted.stderr);
  const edits = (await lsp.ask('textDocument/formatting', { textDocument: { uri: URI }, options: { tabSize: 2, insertSpaces: true } })).result;
  assert.equal(edits.length, 1);
  assert.deepEqual(edits[0].range, span(0, 0, 0, oneLine.length));
  assert.equal(edits[0].newText, formatted.stdout, 'the edit writes what portable-doc format writes');

  const block = '{"type":"paragraph","text":"Install it."}';
  const from = oneLine.indexOf(block);
  const ranged = (await lsp.ask('textDocument/rangeFormatting', { textDocument: { uri: URI }, range: span(0, from, 0, from + block.length), options: {} })).result;
  assert.deepEqual(ranged, [{ range: span(0, from, 0, from + block.length), newText: '{\n  "type": "paragraph",\n  "text": "Install it."\n}' }]);
  assert.deepEqual((await lsp.ask('textDocument/rangeFormatting', { textDocument: { uri: URI }, range: span(0, from, 0, from + 10), options: {} })).result, [], 'part of a block gets no edit');

  // The doc as format lays it out: blocks at lines 3-7, 8-11, 12-16 and 17-20, h2 sections at 3-11 and 12-20.
  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: URI, version: 2 }, contentChanges: [{ text: formatted.stdout }] } });
  assert.deepEqual((await lsp.ask('textDocument/formatting', { textDocument: { uri: URI }, options: {} })).result, [], 'a doc laid out already gets no edit');
  const folds = (await lsp.ask('textDocument/foldingRange', { textDocument: { uri: URI } })).result;
  assert.deepEqual(folds.map((f) => [f.startLine, f.endLine, f.kind]), [[3, 7, 'region'], [8, 11, 'region'], [12, 16, 'region'], [17, 20, 'region'], [3, 11, 'region'], [12, 20, 'region']]);

  const lines = formatted.stdout.split('\n');
  assert.equal(lines[10], '      "text": "Install it."');
  const [chain] = (await lsp.ask('textDocument/selectionRange', { textDocument: { uri: URI }, positions: [{ line: 10, character: 17 }] })).result;
  const ranges = [];
  for (let s = chain; s; s = s.parent) ranges.push(s.range);
  assert.deepEqual(ranges.slice(0, 4), [span(10, 14, 10, 27), span(10, 6, 10, 27), span(8, 4, 11, 5), span(3, 4, 11, 5)], 'the value, its field, its block, its section');
  assert.deepEqual(ranges.at(-1), span(0, 0, 22, 1), 'the whole doc last');

  assert.deepEqual((await lsp.ask('textDocument/formatting', { textDocument: { uri: BAD }, options: {} })).result, [], 'bad JSON gets no edit');
  assert.deepEqual((await lsp.ask('textDocument/foldingRange', { textDocument: { uri: BAD } })).result, []);
  assert.equal((await lsp.ask('textDocument/selectionRange', { textDocument: { uri: BAD }, positions: [{ line: 0, character: 3 }] })).result, null);

  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('lsp formats with --canonical key order when portable-doc.json asks for it', { timeout: LSP_TIMEOUT_MS }, () => {
  const text = '{"blocks":[{"id":"a","text":"x","type":"paragraph"}],"title":"T"}';
  assert.equal(formatting(text, false)[0].newText, '{\n  "blocks": [\n    {\n      "id": "a",\n      "text": "x",\n      "type": "paragraph"\n    }\n  ],\n  "title": "T"\n}\n');
  assert.equal(formatting(text, true)[0].newText, '{\n  "title": "T",\n  "blocks": [\n    {\n      "type": "paragraph",\n      "id": "a",\n      "text": "x"\n    }\n  ]\n}\n');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-format-'));
  try {
    const doc = path.join(dir, 'guide.json');
    assert.equal(canonicalFor(doc), false);
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "format": { "canonical": true } }');
    assert.equal(canonicalFor(doc), true);
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "format": { "canonical": "yes" } }');
    assert.equal(canonicalFor(doc), false, 'a bad config asks for nothing');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('lsp indents as the editor asks: tabSize spaces, or a tab when insertSpaces is false', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  lsp.send({ method: 'initialized', params: {} });
  const laid = (indent) => spawnSync(process.execPath, [BIN, 'format', '--indent', indent], { input: oneLine, encoding: 'utf8' }).stdout;
  const [four, tab] = [laid('4'), laid('tab')];
  assert.match(four, /^ {4}"title"/m);
  assert.match(tab, /^\t"title"/m);
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version: 1, text: four } } });
  const format = (options) => lsp.ask('textDocument/formatting', { textDocument: { uri: URI }, options }).then((r) => r.result);
  assert.deepEqual(await format({ tabSize: 4, insertSpaces: true }), [], 'a doc laid out with four spaces gets no edit');
  const tabbed = await format({ tabSize: 4, insertSpaces: false });
  assert.equal(tabbed.length, 1);
  assert.equal(tabbed[0].newText, tab, 'the edit writes what format --indent tab writes');

  const block = '{"type":"paragraph","text":"Install it."}';
  const from = oneLine.indexOf(block);
  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: URI, version: 2 }, contentChanges: [{ text: oneLine }] } });
  const ranged = (await lsp.ask('textDocument/rangeFormatting', { textDocument: { uri: URI }, range: span(0, from, 0, from + block.length), options: { tabSize: 4, insertSpaces: true } })).result;
  assert.deepEqual(ranged, [{ range: span(0, from, 0, from + block.length), newText: '{\n    "type": "paragraph",\n    "text": "Install it."\n}' }]);

  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
