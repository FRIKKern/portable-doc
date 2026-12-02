import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { lineStarts, positionAt } from './lsp-text.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask and stop. */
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

const link = (href) => `    { "type": "paragraph", "content": [{ "type": "text", "value": "see", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const doc = (...rows) => `{\n  "blocks": [\n${rows.join(',\n')}\n  ]\n}\n`;
const heading = (text) => `    { "type": "heading", "level": 2, "text": "${text}" }`;

test('lsp completes link addresses in an href: own #anchors with their texts, sibling docs, another doc\'s anchors; nothing new elsewhere', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-complete-links-'));
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'guide.json'), doc(heading('Getting started'), heading('Install'), '    { "type": "paragraph", "id": "faq", "text": "Ask" }'));
  fs.writeFileSync(path.join(dir, 'notes.json'), doc(heading('Notes')));
  fs.writeFileSync(path.join(dir, 'sub', 'deep.json'), doc(heading('Deep')));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{}\n');
  const file = path.join(dir, 'index.json');
  const uri = pathToFileURL(file).href;
  const text = doc(heading('Welcome home'), heading('Welcome home'), '    { "type": "paragraph", "id": "intro", "text": "Hi" }', link('#'), link('./'), link('./guide.json#'), link('gu'), '    { "type": "code", "text": "#" }');
  fs.writeFileSync(file, text);
  const starts = lineStarts(text);
  // The position just before the closing quote of the `n`th string whose words end with `words`.
  const at = (words, n = 0) => {
    let i = -1;
    for (let k = 0; k <= n; k++) i = text.indexOf(`${words}"`, i + 1);
    return positionAt(starts, i + words.length);
  };

  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  assert.deepEqual(init.result.capabilities.completionProvider.triggerCharacters, ['"', '#', '/']);
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
  const complete = async (position) => (await lsp.ask('textDocument/completion', { textDocument: { uri }, position })).result;
  const labels = (r) => r.items.map((i) => [i.label, i.detail]);

  const own = await complete(at('"href": "#'));
  assert.deepEqual(labels(own), [['#welcome-home', 'Welcome home'], ['#welcome-home-2', 'Welcome home'], ['#intro', 'block id, paragraph']]);
  const end = at('"href": "#');
  assert.deepEqual(own.items[0].textEdit, { range: { start: { ...end, character: end.character - 1 }, end }, newText: '#welcome-home' }, 'the item replaces what is typed in the string');

  const sibling = await complete(at('"href": "./'));
  assert.deepEqual(sibling.items.map((i) => i.label), ['./guide.json', './notes.json', './sub/deep.json'], 'docs under the folder, not the open doc, not portable-doc.json');

  const other = await complete(at('"href": "./guide.json#'));
  assert.deepEqual(labels(other), [['./guide.json#getting-started', 'Getting started'], ['./guide.json#install', 'Install'], ['./guide.json#faq', 'block id, paragraph']]);

  const bare = await complete(at('"href": "gu'));
  assert.deepEqual(bare.items.map((i) => i.label), ['guide.json']);

  const outside = await complete(at('"text": "#'));
  assert.equal(outside, null, 'a # outside an href offers nothing');

  // While the string is typed and not yet closed, the doc's own anchors still come.
  const open = text.replace('"href": "#"', '"href": "#');
  lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: open }] } });
  const typing = await complete(positionAt(lineStarts(open), open.indexOf('"href": "#') + '"href": "#'.length));
  assert.deepEqual(typing.items.map((i) => i.label), ['#welcome-home', '#welcome-home-2', '#intro']);

  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
