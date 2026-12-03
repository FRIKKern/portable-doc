import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { lineStarts, offsetAt } from './lsp-text.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
// A fetch that leaves a mark when called, loaded into the server before it starts.
const STUB = `data:text/javascript,${encodeURIComponent("import fs from 'node:fs'; globalThis.fetch = async () => { fs.writeFileSync(process.env.FETCH_MARK, 'called'); throw new Error('no fetch'); };")}`;

/** portable-doc lsp as a child with fetch stubbed: send, ask and its exit. */
function client(mark) {
  const child = spawn(process.execPath, ['--import', STUB, BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, FETCH_MARK: mark } });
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

const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "image", "src": "./dot.png", "alt": "A red dot", "width": 1, "height": 1 },',
  '    { "type": "image", "src": "./dot.png", "alt": "IMG_1.jpg" },',
  '    { "type": "image", "src": "https://example.com/dot.png", "alt": "A dot on the web" },',
  '    { "type": "image", "src": "../outside.png", "alt": "A dot outside" }',
  '  ]',
  '}',
];

test('lsp hovers an image src with its file size, alt and problems, and fills width and height from a local file', async () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-images-'));
  const dir = path.join(top, 'doc');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'dot.png'), PNG);
  fs.writeFileSync(path.join(top, 'outside.png'), PNG);
  const mark = path.join(top, 'fetched');
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const text = rows.join('\n');
  const lsp = client(mark);
  await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
  // The hover on the src value of the block on `line`, its markdown lines.
  const hover = async (line) => {
    const character = rows[line].indexOf('"src": "') + '"src": "'.length + 2;
    const r = await lsp.ask('textDocument/hover', { textDocument: { uri }, position: { line, character } });
    return r.result.contents.value.split('\n\n');
  };

  const sized = await hover(2);
  assert.equal(sized[0], '**image** ./dot.png');
  assert.equal(sized[1], 'file: 1 x 1 (png)');
  assert.equal(sized[2], 'alt: A red dot');
  assert.equal(sized[3], 'problems: none');

  const named = await hover(3);
  assert.equal(named[1], 'file: 1 x 1 (png)');
  assert.equal(named[2], 'alt: IMG\\_1.jpg');
  assert.equal(named[3], 'problems: alt-filename, no-size');

  const web = await hover(4);
  assert.equal(web[0], '**image** https://example.com/dot.png');
  assert.equal(web[1], 'file: a web address, not fetched');

  const outside = await hover(5);
  assert.equal(outside[0], '**image** ../outside.png');
  assert.equal(outside[1], 'file: outside the doc’s folder, not read');
  assert.ok(!outside.join('\n').includes('1 x 1'), 'a file above the doc’s folder is not read');

  const actions = async (line) => (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range: { start: { line, character: 0 }, end: { line, character: 0 } }, context: { diagnostics: [], only: ['quickfix'] } })).result.filter((a) => a.title === 'Fill width and height');
  assert.deepEqual(await actions(2), [], 'an image that sets its size gets no fill');
  assert.deepEqual(await actions(4), [], 'a web address is not fetched for a size');
  assert.deepEqual(await actions(5), [], 'a file outside the doc’s folder is not read for a size');
  const [fill, ...more] = await actions(3);
  assert.equal(more.length, 0);
  assert.equal(fill.kind, 'quickfix');
  const starts = lineStarts(text);
  let after = text;
  for (const e of fill.edit.changes[uri].toReversed()) after = after.slice(0, offsetAt(text, starts, e.range.start)) + e.newText + after.slice(offsetAt(text, starts, e.range.end));
  const block = JSON.parse(after).blocks[1];
  assert.deepEqual([block.width, block.height], [1, 1]);
  assert.equal(after.split('\n').length, rows.length, 'only the size is added; the block keeps its layout');

  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
  assert.equal(fs.existsSync(mark), false, 'fetch is never called');
});
