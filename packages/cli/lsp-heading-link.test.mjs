import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: request(method, params) for its reply, notify(method, params), and stop() for its exit code. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && m.method === undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request,
    notify: (method, params) => send({ method, params }),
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

const lines = (...rows) => rows.join('\n');
const setup = lines(
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Install" },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "Run the installer." }] },',
  '    { "type": "heading", "level": 2, "text": "Use it", "id": "usage" }',
  '  ]',
  '}',
  '',
);
// A doc where a block already has the id install, so the heading gets install-2.
const taken = setup.replace('{ "type": "paragraph",', '{ "type": "paragraph", "id": "install",');
const at = (line) => ({ start: { line, character: 4 }, end: { line, character: 4 } });

test('lsp: Copy link to this heading returns ./guide/setup.json#install; Give this heading an id adds install, or install-2 when taken, and only where no id is set', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-heading-link-')));
  const lsp = client();
  try {
    fs.mkdirSync(path.join(dir, 'guide'));
    fs.writeFileSync(path.join(dir, 'guide', 'setup.json'), setup);
    fs.writeFileSync(path.join(dir, 'guide', 'taken.json'), taken);
    const uri = pathToFileURL(path.join(dir, 'guide', 'setup.json')).href;
    const takenUri = pathToFileURL(path.join(dir, 'guide', 'taken.json')).href;
    const init = await lsp.request('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    assert.deepEqual(init.result.capabilities.executeCommandProvider, { commands: ['portable-doc.copyLink', 'portable-doc.showReport', 'portable-doc.refreshContents', 'portable-doc.fixLinksInFolder', 'portable-doc.fixAllInFolder', 'portable-doc.showBacklinks', 'portable-doc.preview'] });
    lsp.notify('initialized', {});
    lsp.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'json', version: 1, text: setup } });
    lsp.notify('textDocument/didOpen', { textDocument: { uri: takenUri, languageId: 'json', version: 1, text: taken } });
    const actions = async (u, line, only) => (await lsp.request('textDocument/codeAction', { textDocument: { uri: u }, range: at(line), context: { diagnostics: [], ...(only ? { only } : {}) } })).result;
    const titled = (list, title) => list.find((a) => a.title === title);

    // Copy link: a command whose answer is the link, relative to the workspace folder.
    const install = await actions(uri, 2);
    const copy = titled(install, 'Copy link to this heading');
    assert.equal(copy?.command.command, 'portable-doc.copyLink');
    const link = await lsp.request('workspace/executeCommand', { command: copy.command.command, arguments: copy.command.arguments });
    assert.equal(link.result, './guide/setup.json#install');

    // Give this heading an id: the slug ids writes, set right after the type, the doc otherwise as it was.
    const give = titled(install, 'Give this heading an id');
    assert.equal(give?.kind, 'quickfix.id');
    const given = apply(setup, give.edit, uri);
    assert.equal(given, setup.replace('"type": "heading", "level": 2, "text": "Install"', '"type": "heading", "id": "install", "level": 2, "text": "Install"'));
    assert.ok(titled(await actions(uri, 2, ['quickfix']), 'Give this heading an id'), 'offered when only quick fixes are asked');
    assert.equal(titled(await actions(uri, 2, ['quickfix']), 'Copy link to this heading'), undefined, 'a command has no kind, so a kind filter leaves it out');

    // A heading with an id gets its link by the id, and no fix.
    const usage = await actions(uri, 4);
    assert.equal(titled(usage, 'Give this heading an id'), undefined);
    const usageLink = titled(usage, 'Copy link to this heading').command;
    assert.equal((await lsp.request('workspace/executeCommand', { command: usageLink.command, arguments: usageLink.arguments })).result, './guide/setup.json#usage');

    // A paragraph is not a heading.
    const para = await actions(uri, 3);
    assert.equal(titled(para, 'Copy link to this heading'), undefined);
    assert.equal(titled(para, 'Give this heading an id'), undefined);

    // An id already in the doc is not given twice.
    const second = titled(await actions(takenUri, 2), 'Give this heading an id');
    assert.match(apply(taken, second.edit, takenUri), /"type": "heading", "id": "install-2", "level": 2, "text": "Install"/);

    // Another command is still not one the server has.
    assert.equal((await lsp.request('workspace/executeCommand', { command: 'nothing' })).error.code, -32601);
    assert.equal(await lsp.stop(), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
