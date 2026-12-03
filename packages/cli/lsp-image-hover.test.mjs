// portable-doc lsp's image hover and Fill width and height (lsp-image-hover.js), over the framed server: a src
// naming a 1x1 PNG beside the doc shows 1 x 1, its alt and no problems; a file-name alt shows alt-filename; the
// quick fix sets width and height from the file; a web address is shown as is and never fetched; a file outside
// the doc's folder is not read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { frame, framer, server } from './lsp-core.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/** A folder holding docs/pixel.png, with outside.png one folder up; the uri of docs/page.json. */
function folder() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-image-'));
  fs.mkdirSync(path.join(root, 'docs'));
  fs.writeFileSync(path.join(root, 'docs', 'pixel.png'), PNG);
  fs.writeFileSync(path.join(root, 'outside.png'), PNG);
  return { root, uri: pathToFileURL(path.join(root, 'docs', 'page.json')).href };
}

/** An in-process portable-doc lsp: open(text) and request(method, params), answered at once. */
function client(uri) {
  const replies = new Map();
  const decode = framer((m) => (m.id !== undefined && m.method === undefined ? replies.get(m.id)?.(m.result) : undefined));
  const lsp = server((t) => decode(Buffer.from(t)), 'test');
  const send = (m) => lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', ...m })));
  let id = 0;
  return {
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } }),
    request(method, params) {
      let got;
      replies.set(++id, (r) => (got = r));
      send({ id, method, params });
      return got;
    },
  };
}

/** The doc's text, one image per line from line 2: each [src, alt]. */
const doc = (...list) => ['{', '  "blocks": [', ...list.map(([src, alt], i) => `    { "type": "image", "src": ${JSON.stringify(src)}, "alt": ${JSON.stringify(alt)} }${i < list.length - 1 ? ',' : ''}`), '  ]', '}'].join('\n');
// A place inside line `line`'s src value.
const onSrc = (text, line) => ({ line, character: text.split('\n')[line].indexOf('"src": "') + 9 });

test('hover on a src naming a 1x1 PNG beside the doc shows 1 x 1, its alt and no problems; a file-name alt shows alt-filename', () => {
  const { uri } = folder();
  const text = doc(['./pixel.png', 'One red dot'], ['./pixel.png', 'IMG_1.jpg']);
  const lsp = client(uri);
  lsp.open(text);
  const one = lsp.request('textDocument/hover', { textDocument: { uri }, position: onSrc(text, 2) }).contents.value;
  assert.match(one, /Size: 1 x 1/);
  assert.match(one, /Alt: One red dot/);
  // No size set on the block is a problem of its own; nothing else is.
  assert.deepEqual([...one.matchAll(/^- ([a-z-]+):/gm)].map((m) => m[1]), ['no-size']);
  const two = lsp.request('textDocument/hover', { textDocument: { uri }, position: onSrc(text, 3) }).contents.value;
  assert.match(two, /- alt-filename:/);
});

test('an image with its width and height set shows Problems: none', () => {
  const { uri } = folder();
  const text = ['{', '  "blocks": [', '    { "type": "image", "src": "./pixel.png", "alt": "One red dot", "width": 1, "height": 1 }', '  ]', '}'].join('\n');
  const lsp = client(uri);
  lsp.open(text);
  const value = lsp.request('textDocument/hover', { textDocument: { uri }, position: onSrc(text, 2) }).contents.value;
  assert.match(value, /Size: 1 x 1; on the block: 1 x 1 set/);
  assert.match(value, /Problems: none/);
});

test('Fill width and height sets width and height to 1 from the file', () => {
  const { uri } = folder();
  const text = doc(['./pixel.png', 'One red dot']);
  const lsp = client(uri);
  lsp.open(text);
  const actions = lsp.request('textDocument/codeAction', { textDocument: { uri }, range: { start: { line: 2, character: 0 }, end: { line: 2, character: 0 } }, context: { diagnostics: [], only: ['quickfix'] } });
  const fix = actions.find((a) => a.title === 'Fill width and height');
  assert.ok(fix, 'offered');
  const [{ range, newText }] = fix.edit.changes[uri];
  const lines = text.split('\n');
  lines[range.start.line] = lines[range.start.line].slice(0, range.start.character) + newText + lines[range.start.line].slice(range.end.character);
  const block = JSON.parse(lines.join('\n')).blocks[0];
  assert.deepEqual([block.width, block.height], [1, 1]);
});

test('an https src is shown as is and never fetched; ../outside.png is not read', (t) => {
  const { root, uri } = folder();
  let fetched = 0;
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetched++;
    throw new Error('no fetch');
  };
  const opened = [];
  const openSync = fs.openSync;
  fs.openSync = (file, ...rest) => {
    opened.push(String(file));
    return openSync(file, ...rest);
  };
  t.after(() => {
    globalThis.fetch = fetch;
    fs.openSync = openSync;
  });
  const text = doc(['https://example.com/map.png', 'A map of the harbour'], ['../outside.png', 'A red dot']);
  const lsp = client(uri);
  lsp.open(text);
  const web = lsp.request('textDocument/hover', { textDocument: { uri }, position: onSrc(text, 2) }).contents.value;
  assert.match(web, /https:\/\/example\.com\/map\.png/);
  assert.match(web, /a web address, not fetched/);
  const outside = lsp.request('textDocument/hover', { textDocument: { uri }, position: onSrc(text, 3) }).contents.value;
  assert.match(outside, /Size: not read/);
  const fixes = lsp.request('textDocument/codeAction', { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 6, character: 0 } }, context: { diagnostics: [] } });
  assert.equal(fixes.find((a) => a.title === 'Fill width and height'), undefined, 'neither file is read for a fix');
  assert.equal(fetched, 0);
  assert.deepEqual(opened.filter((f) => f.endsWith('outside.png') || f === path.join(root, 'outside.png')), []);
});
