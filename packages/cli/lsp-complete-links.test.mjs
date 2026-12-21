import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: request(method, params) for its reply, send(message), and stop() for its exit code. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return { request, send, stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited) };
}

const link = (href) => `{ "type": "paragraph", "content": [{ "type": "text", "value": "see", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const docText = (row) =>
  ['{', '  "blocks": [', '    { "type": "heading", "level": 2, "text": "Set up the boat" },', '    { "type": "paragraph", "id": "tides", "text": "High at noon." },', `    ${row}`, '  ]', '}'].join('\n');

test('lsp completes link addresses in an href: own #anchors, sibling docs and their #anchors, nothing new elsewhere', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-complete-links-')));
  fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Install steps' }, { type: 'paragraph', id: 'faq', text: 'Ask.' }] }));
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'deep.json'), '{ "blocks": [] }');
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{}');
  const file = path.join(dir, 'notes.json');
  const uri = pathToFileURL(file).href;

  const lsp = client();
  const init = await lsp.request('initialize', { processId: null, workspaceFolders: [{ uri: pathToFileURL(dir).href, name: 'docs' }], capabilities: {} });
  assert.ok(init.result.capabilities.completionProvider.triggerCharacters.includes('#'));
  let version = 1;
  const at = async (row, typed) => {
    const text = docText(row);
    lsp.send({ method: version === 1 ? 'textDocument/didOpen' : 'textDocument/didChange', params: version === 1 ? { textDocument: { uri, languageId: 'json', version, text } } : { textDocument: { uri, version }, contentChanges: [{ text }] } });
    version++;
    const line = 4;
    const character = `    ${row}`.indexOf(typed) + typed.length;
    return (await lsp.request('textDocument/completion', { textDocument: { uri }, position: { line, character } })).result;
  };

  const own = await at(link('#'), '"href": "#');
  assert.deepEqual(
    own.items.map((i) => [i.label, i.detail]),
    [
      ['#set-up-the-boat', 'Set up the boat'],
      ['#tides', 'paragraph id'],
    ],
  );
  assert.deepEqual(own.items[0].textEdit.range, { start: { line: 4, character: `    ${link('#')}`.indexOf('#') }, end: { line: 4, character: `    ${link('#')}`.indexOf('#') + 1 } });

  const siblings = (await at(link('./'), '"href": "./')).items.map((i) => i.label);
  assert.deepEqual(siblings, ['./guide.json', './sub/deep.json']);

  const bare = (await at(link('gu'), '"href": "gu')).items.map((i) => i.label);
  assert.deepEqual(bare, ['guide.json']);

  const theirs = await at(link('./guide.json#'), '"href": "./guide.json#');
  assert.deepEqual(
    theirs.items.map((i) => [i.label, i.detail]),
    [
      ['./guide.json#install-steps', 'Install steps'],
      ['./guide.json#faq', 'paragraph id'],
    ],
  );

  const outside = await at('{ "type": "paragraph", "text": "#" }', '"text": "#');
  assert.equal(outside, null);
  assert.equal(await lsp.stop(), 0);
});
