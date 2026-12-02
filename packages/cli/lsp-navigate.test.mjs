import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-navigate-'));
const URI = pathToFileURL(path.join(DIR, 'notes.json')).href;

/** portable-doc lsp as a child: request(method, params) for its reply, open(text), and stop() for its exit code. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request,
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version: 1, text } } }),
    stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited),
  };
}

const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "id": "setup", "text": "Setup" },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "Read setup", "marks": [{ "type": "link", "href": "#setup" }] }] },',
  '    { "type": "heading", "level": 2, "id": "usage", "text": "Usage" },',
  '    { "type": "paragraph", "content": [{ "type": "link", "href": "#setup", "children": [{ "type": "text", "value": "back" }] }] },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "Guide", "marks": [{ "type": "link", "href": "./guide.json#install" }] }] }',
  '  ]',
  '}',
];
const doc = rows.join('\n');
/** The position just inside `needle` on `line`. */
const on = (line, needle) => ({ line, character: rows[line].indexOf(needle) + 2 });
const at = (line, needle) => ({ textDocument: { uri: URI }, position: on(line, needle) });

/** `text` with a workspace edit's changes to URI applied, last first. */
function apply(text, edit) {
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const offset = (p) => starts[p.line] + p.character;
  return [...edit.changes[URI]].sort((a, b) => offset(b.range.start) - offset(a.range.start)).reduce((t, e) => t.slice(0, offset(e.range.start)) + e.newText + t.slice(offset(e.range.end)), text);
}

test('lsp navigate: definition, references and rename of a heading id and the #links to it', async () => {
  const guide = ['{', '  "blocks": [', '    { "type": "paragraph", "content": [] },', '    { "type": "heading", "level": 2, "text": "Install" }', '  ]', '}'];
  fs.writeFileSync(path.join(DIR, 'guide.json'), guide.join('\n'));
  const lsp = client();
  const init = await lsp.request('initialize', { processId: null, rootUri: null, capabilities: {} });
  assert.equal(init.result.capabilities.definitionProvider, true);
  assert.equal(init.result.capabilities.referencesProvider, true);
  assert.deepEqual(init.result.capabilities.renameProvider, { prepareProvider: true });
  lsp.open(doc);

  const definition = (await lsp.request('textDocument/definition', at(3, '"#setup"'))).result;
  assert.equal(definition.uri, URI);
  assert.equal(definition.range.start.line, 2, 'the #setup link opens the heading block');

  const other = (await lsp.request('textDocument/definition', at(6, '"./guide.json#install"'))).result;
  assert.equal(other.uri, pathToFileURL(path.join(DIR, 'guide.json')).href);
  assert.equal(other.range.start.line, 3, 'the heading whose anchor is install, in the doc on disk');

  const refs = (await lsp.request('textDocument/references', { ...at(2, '"setup"'), context: { includeDeclaration: false } })).result;
  assert.deepEqual(refs.map((r) => r.range.start.line), [3, 5], 'both links to the heading');

  const prepared = (await lsp.request('textDocument/prepareRename', at(3, '"#setup"'))).result;
  assert.equal(prepared.placeholder, 'setup');

  const renamed = (await lsp.request('textDocument/rename', { ...at(2, '"setup"'), newName: 'install' })).result;
  assert.equal(renamed.changes[URI].length, 3, 'the id and both links');
  const after = JSON.parse(apply(doc, renamed));
  assert.equal(after.blocks[0].id, 'install');
  assert.equal(after.blocks[1].content[0].marks[0].href, '#install');
  assert.equal(after.blocks[3].content[0].href, '#install');
  assert.equal(after.blocks[4].content[0].marks[0].href, './guide.json#install', 'a link to another doc is left alone');

  const taken = await lsp.request('textDocument/rename', { ...at(3, '"#setup"'), newName: 'usage' });
  assert.equal(taken.result, undefined);
  assert.match(taken.error.message, /"usage" is already used, at \/blocks\/2/);

  const spaced = await lsp.request('textDocument/rename', { ...at(2, '"setup"'), newName: 'two words' });
  assert.match(spaced.error.message, /not a valid id/);
  assert.equal(await lsp.stop(), 0);
});
