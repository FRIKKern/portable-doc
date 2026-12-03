// portable-doc lsp's heading links (lsp-heading-link.js), over the stdio server: Copy link to this heading
// answers ./<path from the workspace folder>#<anchor>, and Give this heading an id sets the slug ids writes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: request(method, params) for its reply, send(message), and stop() for its exit code. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && m.method === undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return { request, send, kill: () => child.kill(), stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited) };
}

/** `text` with one workspace edit's change to `uri` applied. */
function apply(text, edit, uri) {
  const [{ range, newText }] = edit.changes[uri];
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  return text.slice(0, at(range.start)) + newText + text.slice(at(range.end));
}

const doc = (paragraphId) =>
  [
    '{',
    '  "blocks": [',
    '    { "type": "heading", "level": 2, "text": "Install" },',
    `    { "type": "paragraph", ${paragraphId ? `"id": "${paragraphId}", ` : ''}"text": "Run the installer." },`,
    '    { "type": "heading", "level": 2, "text": "Usage", "id": "use" }',
    '  ]',
    '}',
  ].join('\n');

test('lsp copies a heading link as ./guide/setup.json#install and gives a heading with no id a stable one', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-heading-link-')));
  fs.mkdirSync(path.join(dir, 'guide'));
  const uri = pathToFileURL(path.join(dir, 'guide', 'setup.json')).href;
  const lsp = client();
  try {
    const init = await lsp.request('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    assert.deepEqual(init.result.capabilities.executeCommandProvider, { commands: ['portable-doc.copyLink'] });
    let text = doc();
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
    const actions = async (line, only) => (await lsp.request('textDocument/codeAction', { textDocument: { uri }, range: { start: { line, character: 6 }, end: { line, character: 6 } }, context: { diagnostics: [], ...(only ? { only } : {}) } })).result;
    const ours = (list) => list.filter((a) => a.title === 'Copy link to this heading' || a.title.startsWith('Give this heading an id'));
    const run = async (action) => (await lsp.request('workspace/executeCommand', { command: action.command.command, arguments: action.command.arguments })).result;

    const onInstall = ours(await actions(2));
    assert.deepEqual(onInstall.map((a) => [a.title, a.kind]), [['Copy link to this heading', 'source'], ['Give this heading an id: install', 'quickfix.id']]);
    assert.equal(await run(onInstall[0]), './guide/setup.json#install');
    assert.deepEqual(JSON.parse(apply(text, onInstall[1].edit, uri)).blocks[0], { type: 'heading', id: 'install', level: 2, text: 'Install' });
    assert.equal(apply(text, onInstall[1].edit, uri).split('\n').length, text.split('\n').length, 'only the id is added; the block keeps its layout');
    assert.deepEqual(ours(await actions(2, ['quickfix'])).map((a) => a.kind), ['quickfix.id'], 'asked for quickfixes, the id fix alone');

    const onUsage = ours(await actions(4));
    assert.deepEqual(onUsage.map((a) => a.title), ['Copy link to this heading'], 'a heading with an id is not offered the fix');
    assert.equal(await run(onUsage[0]), './guide/setup.json#use');
    assert.deepEqual(ours(await actions(3)), [], 'a paragraph gets neither');

    text = doc('install');
    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text }] } });
    const taken = ours(await actions(2)).find((a) => a.kind === 'quickfix.id');
    assert.equal(taken.title, 'Give this heading an id: install-2');
    assert.equal(JSON.parse(apply(text, taken.edit, uri)).blocks[0].id, 'install-2');

    const refused = await lsp.request('workspace/executeCommand', { command: 'portable-doc.copyLink', arguments: [uri, '/blocks/1'] });
    assert.match(refused.error.message, /no heading at \/blocks\/1/);
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
