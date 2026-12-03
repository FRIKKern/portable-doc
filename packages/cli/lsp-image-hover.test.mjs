import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { FILL } from './lsp-image-hover.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
// A 1 x 1 PNG.
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/** portable-doc lsp as a child, with `preload` imported first: send, ask, the next message that matches, and its exit. */
function client(preload, env) {
  const child = spawn(process.execPath, ['--import', pathToFileURL(preload).href, BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...env } });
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
    kill: () => child.kill(),
  };
}

const text = [
  '{',
  '  "blocks": [',
  '    { "type": "image", "src": "./dot.png", "alt": "A red dot on white", "width": 1, "height": 1 },',
  '    { "type": "image", "src": "./dot.png", "alt": "IMG_1.jpg" },',
  '    { "type": "image", "src": "https://example.com/map.png", "alt": "The harbour map", "width": 640, "height": 480 },',
  '    { "type": "image", "src": "../outside.png", "alt": "A dot outside" }',
  '  ]',
  '}',
].join('\n');

test('lsp hovers an image src with its file size, alt and problems, fills width and height from a local file, never fetches a web address and never reads outside the doc folder', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-image-'));
  const dir = path.join(root, 'docs');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'dot.png'), DOT);
  fs.writeFileSync(path.join(root, 'outside.png'), DOT);
  const log = path.join(root, 'fetched.txt');
  const stub = path.join(root, 'stub-fetch.mjs');
  fs.writeFileSync(stub, "import fs from 'node:fs';\nglobalThis.fetch = async (url) => {\n  fs.appendFileSync(process.env.PD_FETCH_LOG, `${url}\\n`);\n  throw new Error('fetch is stubbed');\n};\n");
  const uri = pathToFileURL(path.join(dir, 'notes.json')).href;
  const lsp = client(stub, { PD_FETCH_LOG: log });
  try {
    await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.send({ method: 'initialized', params: {} });
    const published = lsp.next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
    await published;
    const lines = text.split('\n');
    const hoverOn = async (line, needle) => (await lsp.ask('textDocument/hover', { textDocument: { uri }, position: { line, character: lines[line].indexOf(needle) + 2 } })).result;

    const sized = await hoverOn(2, '"./dot.png"');
    assert.equal(sized.contents.kind, 'markdown');
    assert.match(sized.contents.value, /File: 1 x 1 PNG/);
    assert.match(sized.contents.value, /Alt: A red dot on white/);
    assert.match(sized.contents.value, /Problems: none/);
    assert.deepEqual(sized.range, { start: { line: 2, character: lines[2].indexOf('"./dot.png"') }, end: { line: 2, character: lines[2].indexOf('"./dot.png"') + '"./dot.png"'.length } });

    const named = await hoverOn(3, '"./dot.png"');
    assert.match(named.contents.value, /File: 1 x 1 PNG/);
    assert.match(named.contents.value, /Problems: alt-filename, no-size/);

    const web = await hoverOn(4, '"https:');
    assert.match(web.contents.value, /https:\/\/example\.com\/map\.png/);
    assert.match(web.contents.value, /File: a web address, shown as is and not fetched/);
    assert.match(web.contents.value, /Problems: none/);

    const outside = await hoverOn(5, '"../outside.png"');
    assert.match(outside.contents.value, /File: not read: outside the doc's folder/);
    assert.doesNotMatch(outside.contents.value, /1 x 1/);

    const actions = async (line) => (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range: { start: { line, character: 0 }, end: { line, character: 0 } }, context: { diagnostics: [] } })).result.filter((a) => a.title === FILL);
    const [fill, ...more] = await actions(3);
    assert.equal(more.length, 0);
    assert.equal(fill.kind, 'quickfix');
    const [edit] = fill.edit.changes[uri];
    const at = edit.range.start;
    const filled = lines.map((l, i) => (i === at.line ? l.slice(0, at.character) + edit.newText + l.slice(at.character) : l)).join('\n');
    const block = JSON.parse(filled).blocks[1];
    assert.deepEqual([block.width, block.height, block.src, block.alt], [1, 1, './dot.png', 'IMG_1.jpg']);
    assert.deepEqual(await actions(2), [], 'a block that sets its size gets no fill');
    assert.deepEqual(await actions(4), [], 'a web address gets no fill');
    assert.deepEqual(await actions(5), [], 'a file outside the doc folder is not read, so no fill');

    assert.equal(fs.existsSync(log), false, 'fetch was never called');
  } finally {
    lsp.send({ method: 'exit' });
    const timer = setTimeout(lsp.kill, 5000);
    await lsp.exited;
    clearTimeout(timer);
    fs.rmSync(root, { recursive: true, force: true });
  }
});
