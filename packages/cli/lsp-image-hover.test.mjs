// portable-doc lsp: hover on an image's src shows its file's size, its alt and the problems portable-doc images
// lists for it; "Fill width and height" sets both from a local file. Web addresses are never fetched and a path
// outside the doc's folder is never read.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { imageHover, localFile } from './lsp-image-hover.js';
import { lineStarts, offsetAt } from './lsp-text.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
// A 1x1 PNG: signature, then an IHDR chunk of width 1 and height 1.
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');

/** portable-doc lsp as a child, with `preload` run before it: ask(method, params) for its reply. */
function client(preload) {
  const child = spawn(process.execPath, ['--import', pathToFileURL(preload).href, BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const seen = [];
  const waiting = [];
  const settle = () => {
    for (const w of [...waiting]) {
      const at = seen.findIndex(w.match);
      if (at !== -1) waiting.splice(waiting.indexOf(w), 1), w.resolve(seen.splice(at, 1)[0]);
    }
  };
  child.stdout.on('data', framer((m) => (seen.push(m), settle())));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const next = (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle()));
  let id = 0;
  return {
    send,
    ask(method, params) {
      const n = ++id;
      send({ id: n, method, params });
      return next((m) => m.id === n && m.method === undefined);
    },
    exited: new Promise((resolve) => child.on('exit', resolve)),
    kill: () => child.kill(),
  };
}

// One image a line from line 2, so image N sits on line N + 2.
const doc = (...blocks) => `{\n  "blocks": [\n    ${blocks.join(',\n    ')}\n  ]\n}\n`;
const TEXT = doc(
  '{ "type": "image", "src": "./dot.png", "alt": "A red dot", "width": 1, "height": 1 }',
  '{ "type": "image", "src": "./dot.png", "alt": "IMG_1.jpg" }',
  '{ "type": "image", "src": "https://example.com/map.png", "alt": "Map", "width": 4, "height": 3 }',
  '{ "type": "image", "src": "../outside.png", "alt": "Outside" }',
);
// The place inside the src string on a line.
const onSrc = (line) => ({ line, character: TEXT.split('\n')[line].indexOf('"src"') + 10 });

function applied(text, edits) {
  const starts = lineStarts(text);
  for (const e of [...edits].reverse()) text = text.slice(0, offsetAt(text, starts, e.range.start)) + e.newText + text.slice(offsetAt(text, starts, e.range.end));
  return text;
}

test('lsp hovers an image src with its size, alt and problems, fills width and height, never fetches and never reads outside the folder', async () => {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-image-')));
  const dir = path.join(top, 'docs');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'dot.png'), PNG);
  fs.writeFileSync(path.join(top, 'outside.png'), PNG);
  // A link beside the doc that leads out of its folder is not followed.
  fs.symlinkSync(path.join(top, 'outside.png'), path.join(dir, 'link.png'));
  assert.equal(localFile('./link.png', path.join(dir, 'guide.json')), null);
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, TEXT);
  // A stubbed fetch that leaves a mark if it is ever called.
  const fetched = path.join(top, 'fetched');
  const preload = path.join(top, 'no-fetch.mjs');
  fs.writeFileSync(preload, `import fs from 'node:fs';\nglobalThis.fetch = async (...a) => { fs.appendFileSync(${JSON.stringify(fetched)}, String(a[0]) + '\\n'); throw new Error('no fetch'); };\n`);
  const uri = pathToFileURL(file).href;
  const lsp = client(preload);
  try {
    await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    lsp.send({ method: 'initialized', params: {} });
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: TEXT } } });
    const hover = async (line) => (await lsp.ask('textDocument/hover', { textDocument: { uri }, position: onSrc(line) })).result;

    const dot = await hover(2);
    assert.match(dot.contents.value, /size: 1 x 1 \(from the file\)/);
    assert.match(dot.contents.value, /alt: A red dot/);
    assert.match(dot.contents.value, /problems: none/);
    assert.equal(dot.range.start.line, 2);

    const named = await hover(3);
    assert.match(named.contents.value, /problems: `alt-filename`, `no-size`/);

    const web = await hover(4);
    assert.match(web.contents.value, /`https:\/\/example\.com\/map\.png`/);
    assert.match(web.contents.value, /a web address: shown as is, not fetched/);

    const outside = await hover(5);
    assert.match(outside.contents.value, /not read: outside the doc's folder/);
    assert.doesNotMatch(outside.contents.value, /1 x 1/);

    const actions = (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range: { start: { line: 3, character: 0 }, end: { line: 3, character: 0 } }, context: { diagnostics: [] } })).result;
    const fill = actions.filter((a) => a.title === 'Fill width and height');
    assert.equal(fill.length, 1, 'one fix, for the image on that line');
    const fixed = JSON.parse(applied(TEXT, fill[0].edit.changes[uri]));
    assert.deepEqual(fixed.blocks[1], { type: 'image', width: 1, height: 1, src: './dot.png', alt: 'IMG_1.jpg' });
    // ../outside.png has no size either, but it is outside the doc's folder: no fix.
    const none = (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range: { start: { line: 5, character: 0 }, end: { line: 5, character: 0 } }, context: { diagnostics: [] } })).result;
    assert.equal(none.filter((a) => a.title === 'Fill width and height').length, 0);

    assert.equal(fs.existsSync(fetched), false, 'fetch was never called');
    await lsp.ask('shutdown', null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    lsp.kill();
  }
});

test('the image hover reads no file outside the doc folder and none over 50 MB', () => {
  const dir = path.join(os.tmpdir(), 'docs');
  const file = path.join(dir, 'guide.json');
  assert.equal(localFile('../outside.png', file), null);
  assert.equal(localFile('./a/../../outside.png', file), null);
  assert.equal(localFile('https://example.com/a.png', file), null);
  assert.equal(localFile('/img/a.png', file), null);
  assert.equal(localFile('./img/a.png', file), path.join(dir, 'img', 'a.png'));
  const reads = [];
  const io = { stat: () => ({ isFile: () => true, size: 50 * 1024 * 1024 }), size: (f) => (reads.push(f), { width: 9, height: 9 }) };
  assert.match(imageHover(TEXT, onSrc(2), file, io).contents.value, /over 50 MB, so not read/);
  imageHover(TEXT, onSrc(5), file, io);
  assert.deepEqual(reads, []);
  assert.equal(imageHover(TEXT, { line: 2, character: 4 }, file, io), null, 'not on the src, no image hover');
});
