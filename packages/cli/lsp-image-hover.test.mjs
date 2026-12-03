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
// A 1 x 1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/** portable-doc lsp as a child, started with `pre` (a module run first): send, ask, and stop. */
function client(pre) {
  const child = spawn(process.execPath, ['--import', pathToFileURL(pre).href, BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const seen = [];
  const waiting = [];
  const settle = () => {
    for (const w of [...waiting]) {
      const at = seen.findIndex(w.match);
      if (at !== -1) waiting.splice(waiting.indexOf(w), 1), w.resolve(seen.splice(at, 1)[0]);
    }
  };
  child.stdout.on('data', framer((m) => (seen.push(m), settle())));
  let id = 0;
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return new Promise((resolve) => (waiting.push({ match: (m) => m.id === n, resolve }), settle()));
    },
    stop: () => child.kill(),
  };
}

/** `text` with an action's edits for `uri` made, last first so earlier offsets hold. */
function applied(text, action, uri) {
  const starts = lineStarts(text);
  const edits = action.edit.changes[uri].map((e) => ({ from: offsetAt(text, starts, e.range.start), to: offsetAt(text, starts, e.range.end), newText: e.newText }));
  for (const e of edits.sort((a, b) => b.from - a.from)) text = text.slice(0, e.from) + e.newText + text.slice(e.to);
  return text;
}

const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "image", "src": "./a.png", "alt": "A red dot", "width": 1, "height": 1 },',
  '    { "type": "image", "src": "./a.png", "alt": "IMG_1.jpg", "width": 1, "height": 1 },',
  '    { "type": "image", "src": "https://example.com/map.png", "alt": "Map", "width": 4, "height": 3 },',
  '    { "type": "image", "src": "../outside.png", "alt": "Outside" },',
  '    { "type": "image", "src": "./a.png", "alt": "Dot" }',
  '  ]',
  '}',
];
const text = `${rows.join('\n')}\n`;
// The position inside the src value on `line`.
const onSrc = (line) => ({ line, character: rows[line].indexOf('"src": "') + 9 });

test('lsp hovers an image src with its size, alt and problems, and fills width and height from the file', { timeout: 30000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-lsp-image-'));
  const folder = path.join(root, 'doc');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'a.png'), PNG);
  fs.writeFileSync(path.join(root, 'outside.png'), PNG);
  const doc = path.join(folder, 'guide.json');
  fs.writeFileSync(doc, text);
  // fetch stubbed: any call leaves a mark.
  const mark = path.join(root, 'fetched');
  const pre = path.join(root, 'stub-fetch.mjs');
  fs.writeFileSync(pre, `import fs from 'node:fs';\nglobalThis.fetch = async () => { fs.writeFileSync(${JSON.stringify(mark)}, 'called'); throw new Error('no fetch'); };\n`);
  const c = client(pre);
  t.after(() => c.stop());
  const uri = pathToFileURL(doc).href;
  await c.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  c.send({ method: 'initialized', params: {} });
  c.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
  const hover = async (line) => (await c.ask('textDocument/hover', { textDocument: { uri }, position: onSrc(line) })).result?.contents?.value ?? '';

  const sized = await hover(2);
  assert.match(sized, /1 x 1/);
  assert.match(sized, /alt: A red dot/);
  assert.match(sized, /problems: none/);

  assert.match(await hover(3), /problems: `alt-filename`/);

  const web = await hover(4);
  assert.match(web, /`https:\/\/example\.com\/map\.png`/);
  assert.match(web, /a web address, not fetched/);

  const outside = await hover(5);
  assert.match(outside, /outside the doc's folder, not read/);
  assert.doesNotMatch(outside, /1 x 1/);

  const actions = async (line) => (await c.ask('textDocument/codeAction', { textDocument: { uri }, range: { start: { line, character: 0 }, end: { line, character: 0 } }, context: { diagnostics: [] } })).result.filter((a) => a.title === 'Fill width and height');
  assert.deepEqual(await actions(5), [], 'no fix from a file outside the doc folder');
  assert.deepEqual(await actions(2), [], 'no fix for a sized image');
  const [fill] = await actions(6);
  assert.ok(fill, 'Fill width and height is offered');
  const block = JSON.parse(applied(text, fill, uri)).blocks[4];
  assert.equal(block.width, 1);
  assert.equal(block.height, 1);

  assert.equal(fs.existsSync(mark), false, 'fetch is never called');
});
