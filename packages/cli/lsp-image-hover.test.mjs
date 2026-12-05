// portable-doc lsp's image hover and Fill width and height (lsp-image-hover.js), over the framed server: a src
// naming a 1x1 PNG beside the doc shows 1 x 1, its alt and its problems; Fill width and height sets both from the
// file; a web address is shown as is and never fetched; a file outside the doc's folder is not read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { frame, framer, server } from './lsp-core.js';

// A real 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/** An in-process portable-doc lsp: open(text) and request(method, params), answered at once. */
function client(uri) {
  const replies = new Map();
  const decode = framer((m) => (m.id !== undefined && m.method === undefined ? replies.get(m.id)?.(m) : undefined));
  const lsp = server((t) => decode(Buffer.from(t)), 'test', { today: () => '2026-12-03' });
  const send = (m) => lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', ...m })));
  let id = 0;
  return {
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } }),
    request(method, params) {
      let got;
      replies.set(++id, (m) => (got = m));
      send({ id, method, params });
      assert.equal(got?.error, undefined, got?.error?.message);
      return got.result;
    },
  };
}

const DOC = [
  '{',
  '  "blocks": [',
  '    { "type": "image", "src": "./dot.png", "alt": "A red dot" },',
  '    { "type": "image", "src": "./dot.png", "alt": "IMG_1.jpg", "width": 1, "height": 1 },',
  '    { "type": "image", "src": "https://example.com/map.png", "alt": "Map", "width": 640, "height": 480 },',
  '    { "type": "image", "src": "../outside.png", "alt": "Outside", "width": 1, "height": 1 }',
  '  ]',
  '}',
].join('\n');

/** A folder holding docs/guide.json with dot.png beside it and outside.png one folder up. */
function folder() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-image-'));
  const docs = path.join(root, 'docs');
  fs.mkdirSync(docs);
  fs.writeFileSync(path.join(docs, 'dot.png'), PNG);
  fs.writeFileSync(path.join(root, 'outside.png'), PNG);
  return { root, uri: pathToFileURL(path.join(docs, 'guide.json')).href };
}

const on = (line, word) => ({ line, character: DOC.split('\n')[line].indexOf(word) + 2 });

/** `text` with a workspace edit's changes to `uri` applied, last first. */
function apply(text, edit, uri) {
  const starts = [0];
  for (const m of text.matchAll(/\n/g)) starts.push(m.index + 1);
  const at = (p) => starts[p.line] + p.character;
  return [...edit.changes[uri]].sort((a, b) => at(b.range.start) - at(a.range.start)).reduce((t, e) => t.slice(0, at(e.range.start)) + e.newText + t.slice(at(e.range.end)), text);
}

test('hover on a src naming a 1x1 PNG beside the doc shows 1 x 1, its alt and only its missing size', () => {
  const { root, uri } = folder();
  try {
    const lsp = client(uri);
    lsp.open(DOC);
    const hover = lsp.request('textDocument/hover', { textDocument: { uri }, position: on(2, './dot.png') });
    assert.equal(hover.contents.kind, 'markdown');
    assert.match(hover.contents.value, /^\*\*image\*\* \.\/dot\.png\n\nFile size: 1 x 1\n\nBlock sets: none\n\nAlt: A red dot\n\nProblems: no-size$/);
    assert.equal(hover.range.start.line, 2);
    const sized = lsp.request('textDocument/hover', { textDocument: { uri }, position: on(3, './dot.png') });
    assert.match(sized.contents.value, /File size: 1 x 1\n\nBlock sets: 1 x 1\n\nAlt: IMG\\_1\.jpg\n\nProblems: alt-filename(\n|$)/, 'the lint explanation may follow');
    assert.equal(lsp.request('textDocument/hover', { textDocument: { uri }, position: on(2, 'A red dot') }), null, 'the alt value is not the src');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Fill width and height sets both from the file, and is not offered on a block that sets them', () => {
  const { root, uri } = folder();
  try {
    const lsp = client(uri);
    lsp.open(DOC);
    const actions = lsp.request('textDocument/codeAction', { textDocument: { uri }, range: { start: on(2, 'A red dot'), end: on(2, 'A red dot') }, context: { diagnostics: [], only: ['quickfix'] } });
    const fill = actions.filter((a) => a.title === 'Fill width and height');
    assert.equal(fill.length, 1);
    const fixed = JSON.parse(apply(DOC, fill[0].edit, uri));
    assert.deepEqual(fixed.blocks[0], { type: 'image', src: './dot.png', width: 1, height: 1, alt: 'A red dot' });
    const sized = lsp.request('textDocument/codeAction', { textDocument: { uri }, range: { start: on(3, 'IMG_1'), end: on(3, 'IMG_1') }, context: { diagnostics: [] } });
    assert.deepEqual(sized.filter((a) => a.title === 'Fill width and height'), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('an https src is shown as is and never fetched; ../outside.png is not read', () => {
  const { root, uri } = folder();
  const fetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = async () => {
    fetched++;
    throw new Error('no fetch');
  };
  try {
    const lsp = client(uri);
    lsp.open(DOC);
    const web = lsp.request('textDocument/hover', { textDocument: { uri }, position: on(4, 'https') });
    assert.match(web.contents.value, /^\*\*image\*\* https\\:\/\/example\.com\/map\.png\n\nFile size: not read: a web address is shown as is\n\nBlock sets: 640 x 480\n\nAlt: Map\n\nProblems: none$/);
    const out = lsp.request('textDocument/hover', { textDocument: { uri }, position: on(5, '../outside.png') });
    assert.match(out.contents.value, /File size: not read: it is outside the doc's folder/);
    assert.doesNotMatch(out.contents.value, /1 x 1\n\nBlock/);
    const actions = lsp.request('textDocument/codeAction', { textDocument: { uri }, range: { start: on(4, 'https'), end: on(4, 'https') }, context: { diagnostics: [] } });
    assert.deepEqual(actions.filter((a) => a.title === 'Fill width and height'), []);
    assert.equal(fetched, 0);
  } finally {
    globalThis.fetch = fetch;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
