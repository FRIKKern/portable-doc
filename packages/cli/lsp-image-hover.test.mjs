import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
// A fetch that says it was called, loaded into the server before it starts.
const FETCHED = 'portable-doc-test: fetch called';
const STUB = `data:text/javascript,${encodeURIComponent(`globalThis.fetch = () => { process.stderr.write(${JSON.stringify(`${FETCHED}\n`)}); return Promise.reject(new Error('no fetch')); };`)}`;

/** portable-doc lsp as a child with fetch stubbed: request(method, params), notify(method, params), stop() for its exit code, and its stderr so far. */
function client() {
  const child = spawn(process.execPath, ['--import', STUB, BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const replies = new Map();
  let id = 0;
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));
  child.stdout.on('data', framer((m) => m.id !== undefined && m.method === undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request,
    notify: (method, params) => send({ method, params }),
    stderr: () => stderr,
    kill: () => child.kill(),
    stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited),
  };
}

/** `text` with the one change a workspace edit makes to `uri` applied. */
function apply(text, edit, uri) {
  const [{ range, newText }] = edit.changes[uri];
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  return text.slice(0, at(range.start)) + newText + text.slice(at(range.end));
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const doc = [
  '{',
  '  "blocks": [',
  '    { "type": "image", "src": "./dot.png", "alt": "A red dot", "width": 1, "height": 1 },',
  '    { "type": "image", "src": "./dot.png", "alt": "IMG_1.jpg", "width": 1, "height": 1 },',
  '    { "type": "image", "src": "https://example.com/map.png", "alt": "A map", "width": 4, "height": 3 },',
  '    { "type": "image", "src": "../outside.png", "alt": "Outside", "width": 1, "height": 1 },',
  '    { "type": "image", "src": "./dot.png", "alt": "A blue dot" }',
  '  ]',
  '}',
  '',
].join('\n');
const lines = doc.split('\n');
// The position just inside the src value on line `line`.
const onSrc = (line) => ({ line, character: lines[line].indexOf('"src": "') + '"src": "'.length + 1 });

test('lsp: hover on an image src shows its file size, alt and problems; Fill width and height sets both from a local file; web and outside files are not read', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-image-hover-')));
  const lsp = client();
  try {
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs', 'dot.png'), PNG);
    fs.writeFileSync(path.join(dir, 'outside.png'), PNG);
    fs.writeFileSync(path.join(dir, 'docs', 'guide.json'), doc);
    const uri = pathToFileURL(path.join(dir, 'docs', 'guide.json')).href;
    await lsp.request('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    lsp.notify('initialized', {});
    lsp.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'json', version: 1, text: doc } });
    const hover = async (line) => (await lsp.request('textDocument/hover', { textDocument: { uri }, position: onSrc(line) })).result?.contents.value ?? '';

    const dot = await hover(2);
    assert.match(dot, /- file: 1 x 1 \(png\)/);
    assert.match(dot, /- alt: A red dot/);
    assert.match(dot, /- problems: none/);

    const named = await hover(3);
    assert.match(named, /- file: 1 x 1 \(png\)/);
    assert.match(named, /- problems: `alt-filename`/);

    const web = await hover(4);
    assert.ok(web.includes('https://example.com/map.png'), web);
    assert.match(web, /- file: a web address, not fetched/);

    const outside = await hover(5);
    assert.match(outside, /- file: outside the doc's folder, not read/);
    assert.doesNotMatch(outside, /1 x 1/);

    const actions = async (line) => (await lsp.request('textDocument/codeAction', { textDocument: { uri }, range: { start: onSrc(line), end: onSrc(line) }, context: { diagnostics: [] } })).result;
    const fill = (list) => list.find((a) => a.title === 'Fill width and height');
    assert.equal(fill(await actions(2)), undefined, 'not offered where width and height are set');
    assert.equal(fill(await actions(5)), undefined, 'not offered for a file outside the folder');
    const fix = fill(await actions(6));
    assert.equal(fix?.kind, 'quickfix');
    const filled = JSON.parse(apply(doc, fix.edit, uri));
    assert.deepEqual(filled.blocks[4], { type: 'image', src: './dot.png', width: 1, height: 1, alt: 'A blue dot' });
    const only = (await lsp.request('textDocument/codeAction', { textDocument: { uri }, range: { start: onSrc(6), end: onSrc(6) }, context: { diagnostics: [], only: ['quickfix'] } })).result;
    assert.ok(fill(only), 'offered when only quick fixes are asked');

    assert.equal(await lsp.stop(), 0);
    assert.ok(!lsp.stderr().includes(FETCHED), 'fetch is never called');
  } finally {
    // A failed assert leaves the server running; it must not hold the test open.
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
