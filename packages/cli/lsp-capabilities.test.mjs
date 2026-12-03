import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

// Every capability portable-doc lsp advertises in its initialize reply is asked once, on a small workspace on
// disk, and its reply is checked against the LSP type the client expects. A capability with no row in CAPABILITIES
// fails the test, so a new feature adds its row with the feature.

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

// --- the shape checker: each throws naming the first place that is not the LSP type ---

const isInt = (v) => Number.isInteger(v) && v >= 0;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
function need(ok, where, what) {
  if (!ok) throw new Error(`${where} is not ${what}`);
}
function position(p, where) {
  need(isMap(p) && isInt(p.line) && isInt(p.character), where, 'a Position with line and character');
}
function range(r, where) {
  need(isMap(r), where, 'a Range');
  position(r.start, `${where}.start`);
  position(r.end, `${where}.end`);
  need(r.start.line < r.end.line || (r.start.line === r.end.line && r.start.character <= r.end.character), where, 'a Range whose start is not after its end');
}
function list(v, where, each, { empty = false } = {}) {
  need(Array.isArray(v), where, 'an array');
  need(empty || v.length > 0, where, 'a non-empty array');
  v.forEach((item, i) => each(item, `${where}[${i}]`));
}
function textEdit(e, where) {
  need(isMap(e) && typeof e.newText === 'string', where, 'a TextEdit with newText');
  range(e.range, `${where}.range`);
}
function location(l, where) {
  need(isMap(l) && typeof l.uri === 'string', where, 'a Location with a uri');
  range(l.range, `${where}.range`);
}
function workspaceEdit(e, where) {
  need(isMap(e) && (isMap(e.changes) || Array.isArray(e.documentChanges)), where, 'a WorkspaceEdit with changes or documentChanges');
  if (isMap(e.changes)) {
    need(Object.keys(e.changes).length > 0, `${where}.changes`, 'a map naming at least one doc');
    for (const [uri, edits] of Object.entries(e.changes)) list(edits, `${where}.changes[${uri}]`, textEdit);
  } else list(e.documentChanges, `${where}.documentChanges`, (d, w) => (need(isMap(d?.textDocument), w, 'a TextDocumentEdit'), list(d.edits, `${w}.edits`, textEdit)));
}
function diagnostic(d, where) {
  need(isMap(d) && typeof d.message === 'string', where, 'a Diagnostic with a message');
  range(d.range, `${where}.range`);
  if (d.severity !== undefined) need([1, 2, 3, 4].includes(d.severity), `${where}.severity`, 'a DiagnosticSeverity');
}
function documentSymbol(s, where) {
  need(isMap(s) && typeof s.name === 'string' && isInt(s.kind), where, 'a DocumentSymbol with name and kind');
  range(s.range, `${where}.range`);
  range(s.selectionRange, `${where}.selectionRange`);
  if (s.children !== undefined) list(s.children, `${where}.children`, documentSymbol, { empty: true });
}
function selectionRange(s, where) {
  need(isMap(s), where, 'a SelectionRange');
  range(s.range, `${where}.range`);
  if (s.parent !== undefined) selectionRange(s.parent, `${where}.parent`);
}
function report(r, where) {
  need(isMap(r) && (r.kind === 'full' || r.kind === 'unchanged'), where, 'a diagnostic report of kind full or unchanged');
  if (r.kind === 'full') list(r.items, `${where}.items`, diagnostic, { empty: true });
  else need(typeof r.resultId === 'string', `${where}.resultId`, 'a string');
}

// --- the sample workspace: notes.json (open) links to its own heading and to other.json on disk ---

const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "id": "setup", "text": "Setup" },',
  '    { "type": "heading", "level": 4, "text": "Fees" },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "Read setup", "marks": [{ "type": "link", "href": "#setup" }] }] },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "Elsewhere", "marks": [{ "type": "link", "href": "./other.json#start" }] }] }',
  '  ]',
  '}',
];
const notes = rows.join('\n');
const other = JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Start' }, { type: 'paragraph', text: 'Moorings are paid at the office.' }] }, null, 2);
/** The position `by` characters into the first `needle` on line `line`. */
const at = (line, needle, by = 1) => ({ line, character: rows[line].indexOf(needle) + by });
const onLink = at(4, '"#setup"', 2);
const whole = { start: { line: 0, character: 0 }, end: { line: rows.length, character: 0 } };

/**
 * Each capability the server may advertise: the method it is asked with, its params from the workspace's uris
 * ({ doc, other, moved }), and the check of its reply. `notify` sends a notification and checks the next
 * message of that method for the doc instead of a reply.
 */
export const CAPABILITIES = {
  textDocumentSync: [{ method: 'textDocument/didChange', notify: 'textDocument/publishDiagnostics', params: (u) => ({ textDocument: { uri: u.doc, version: 2 }, contentChanges: [{ text: notes }] }), check: (r, w) => list(r.diagnostics, `${w}.diagnostics`, diagnostic) }],
  diagnosticProvider: [
    { method: 'textDocument/diagnostic', params: (u) => ({ textDocument: { uri: u.other } }), check: report },
    { method: 'workspace/diagnostic', params: () => ({ previousResultIds: [] }), check: (r, w) => list(r?.items, `${w}.items`, (x, wx) => (report(x, wx), need(typeof x.uri === 'string', `${wx}.uri`, 'a string'))) },
  ],
  hoverProvider: [
    {
      method: 'textDocument/hover',
      params: (u) => ({ textDocument: { uri: u.doc }, position: at(2, '"heading"', 2) }),
      check: (r, w) => {
        need(isMap(r) && (typeof r.contents === 'string' || Array.isArray(r.contents) || (isMap(r.contents) && typeof r.contents.value === 'string')), `${w}.contents`, 'MarkupContent or MarkedString');
        if (r.range !== undefined) range(r.range, `${w}.range`);
      },
    },
  ],
  codeActionProvider: [
    {
      method: 'textDocument/codeAction',
      params: (u) => ({ textDocument: { uri: u.doc }, range: whole, context: { diagnostics: [] } }),
      check: (r, w) =>
        list(r, w, (a, wa) => {
          need(isMap(a) && typeof a.title === 'string', wa, 'a CodeAction or Command with a title');
          if (a.kind !== undefined) need(typeof a.kind === 'string', `${wa}.kind`, 'a string');
          if (a.diagnostics !== undefined) list(a.diagnostics, `${wa}.diagnostics`, diagnostic, { empty: true });
          if (a.edit !== undefined) workspaceEdit(a.edit, `${wa}.edit`);
          need(a.edit !== undefined || isMap(a.command) || typeof a.command === 'string', wa, 'an action with an edit or a command');
        }),
    },
  ],
  completionProvider: [
    {
      method: 'textDocument/completion',
      params: (u) => ({ textDocument: { uri: u.doc }, position: at(2, '"heading"') }),
      check: (r, w) =>
        list(Array.isArray(r) ? r : r?.items, `${w}.items`, (c, wc) => {
          need(isMap(c) && typeof c.label === 'string', wc, 'a CompletionItem with a label');
          if (c.kind !== undefined) need(isInt(c.kind), `${wc}.kind`, 'a CompletionItemKind');
          if (c.textEdit !== undefined) textEdit(c.textEdit, `${wc}.textEdit`);
        }),
    },
  ],
  documentSymbolProvider: [{ method: 'textDocument/documentSymbol', params: (u) => ({ textDocument: { uri: u.doc } }), check: (r, w) => list(r, w, documentSymbol) }],
  definitionProvider: [{ method: 'textDocument/definition', params: (u) => ({ textDocument: { uri: u.doc }, position: onLink }), check: (r, w) => (Array.isArray(r) ? list(r, w, location) : location(r, w)) }],
  referencesProvider: [{ method: 'textDocument/references', params: (u) => ({ textDocument: { uri: u.doc }, position: onLink, context: { includeDeclaration: true } }), check: (r, w) => list(r, w, location) }],
  renameProvider: [
    {
      method: 'textDocument/prepareRename',
      params: (u) => ({ textDocument: { uri: u.doc }, position: onLink }),
      check: (r, w) => (isMap(r?.range) ? (range(r.range, `${w}.range`), need(typeof r.placeholder === 'string', `${w}.placeholder`, 'a string')) : range(r, w)),
    },
    { method: 'textDocument/rename', params: (u) => ({ textDocument: { uri: u.doc }, position: onLink, newName: 'getting-started' }), check: workspaceEdit },
  ],
  documentFormattingProvider: [{ method: 'textDocument/formatting', params: (u) => ({ textDocument: { uri: u.doc }, options: { tabSize: 2, insertSpaces: true } }), check: (r, w) => list(r, w, textEdit) }],
  documentRangeFormattingProvider: [
    {
      method: 'textDocument/rangeFormatting',
      params: (u) => ({ textDocument: { uri: u.doc }, range: { start: { line: 3, character: 4 }, end: { line: 3, character: rows[3].length - 1 } }, options: { tabSize: 2, insertSpaces: true } }),
      check: (r, w) => list(r, w, textEdit),
    },
  ],
  foldingRangeProvider: [
    {
      method: 'textDocument/foldingRange',
      params: (u) => ({ textDocument: { uri: u.doc } }),
      check: (r, w) => list(r, w, (f, wf) => need(isMap(f) && isInt(f.startLine) && isInt(f.endLine) && f.startLine <= f.endLine && (f.kind === undefined || typeof f.kind === 'string'), wf, 'a FoldingRange with startLine and endLine')),
    },
  ],
  selectionRangeProvider: [{ method: 'textDocument/selectionRange', params: (u) => ({ textDocument: { uri: u.doc }, positions: [at(2, '"heading"', 2), onLink] }), check: (r, w) => list(r, w, selectionRange) }],
  documentLinkProvider: [
    {
      method: 'textDocument/documentLink',
      params: (u) => ({ textDocument: { uri: u.doc } }),
      check: (r, w) => list(r, w, (l, wl) => (range(l?.range, `${wl}.range`), need(l.target === undefined || typeof l.target === 'string', `${wl}.target`, 'a string'))),
    },
  ],
  inlayHintProvider: [
    {
      method: 'textDocument/inlayHint',
      params: (u) => ({ textDocument: { uri: u.doc }, range: whole }),
      check: (r, w) =>
        list(r, w, (h, wh) => {
          need(isMap(h), wh, 'an InlayHint');
          position(h.position, `${wh}.position`);
          need(typeof h.label === 'string' || (Array.isArray(h.label) && h.label.every((p) => typeof p?.value === 'string')), `${wh}.label`, 'a string or label parts');
        }),
    },
  ],
  'workspace.fileOperations.willRename': [{ method: 'workspace/willRenameFiles', params: (u) => ({ files: [{ oldUri: u.other, newUri: u.moved }] }), check: workspaceEdit }],
};

/** The capability names in an initialize reply's capabilities: each top-level key, and each workspace entry (each file operation) by its path. */
export function advertised(capabilities) {
  const out = [];
  for (const [key, value] of Object.entries(capabilities ?? {})) {
    if (key !== 'workspace') out.push(key);
    else
      for (const [sub, inner] of Object.entries(value ?? {})) {
        if (sub !== 'fileOperations') out.push(`workspace.${sub}`);
        else for (const op of Object.keys(inner ?? {})) out.push(`workspace.fileOperations.${op}`);
      }
  }
  return out;
}

/** The advertised capabilities with no row in `table`. */
export const uncovered = (capabilities, table = CAPABILITIES) => advertised(capabilities).filter((name) => !Object.hasOwn(table, name));

/** Checks one reply of `capability`'s request; throws naming the capability, its method and the place that is wrong. */
export function checkReply(capability, row, reply) {
  if (reply?.error) throw new Error(`${capability} (${row.method}) answered an error: ${reply.error.message}`);
  try {
    row.check(row.notify ? reply.params : reply.result, 'reply');
  } catch (error) {
    throw new Error(`${capability} (${row.method}): ${error.message}`);
  }
}

/** portable-doc lsp as a child: send(message), ask(method, params) for its reply, next(predicate) for the next message that matches. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const seen = [];
  const waiting = [];
  const settle = () => {
    for (const w of [...waiting]) {
      const found = seen.findIndex(w.match);
      if (found !== -1) waiting.splice(waiting.indexOf(w), 1), w.resolve(seen.splice(found, 1)[0]);
    }
  };
  child.stdout.on('data', framer((m) => (seen.push(m), settle())));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const next = (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle()));
  let id = 0;
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return next((m) => m.id === n && m.method === undefined);
    },
    next,
    exited,
  };
}

test('every capability portable-doc lsp advertises answers its sample request with a reply of its LSP shape', { timeout: 60000 }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-caps-')));
  try {
    fs.writeFileSync(path.join(dir, 'notes.json'), notes);
    fs.writeFileSync(path.join(dir, 'other.json'), other);
    const uri = (name) => pathToFileURL(path.join(dir, name)).href;
    const u = { doc: uri('notes.json'), other: uri('other.json'), moved: uri('moved.json') };
    const lsp = client();
    const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    const { capabilities } = init.result;
    assert.deepEqual(uncovered(capabilities), [], 'each advertised capability has a row in CAPABILITIES');
    assert.equal(capabilities.textDocumentSync, 1, 'the sample sends whole texts, as Full sync (1) asks');
    lsp.send({ method: 'initialized', params: {} });
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: u.doc, languageId: 'json', version: 1, text: notes } } });

    const asked = [];
    for (const name of advertised(capabilities)) {
      for (const row of CAPABILITIES[name]) {
        let reply;
        if (row.notify) {
          lsp.send({ method: row.method, params: row.params(u) });
          reply = await lsp.next((m) => m.method === row.notify && m.params?.uri === u.doc);
        } else reply = await lsp.ask(row.method, row.params(u));
        checkReply(name, row, reply);
        asked.push(row.method);
      }
    }
    assert.ok(asked.length >= advertised(capabilities).length, 'every advertised capability was asked');

    const done = await lsp.ask('shutdown');
    assert.equal(done.result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a capability with no row, or a reply whose range has no character, fails naming the capability', () => {
  assert.deepEqual(uncovered({ hoverProvider: true, callHierarchyProvider: true, workspace: { fileOperations: { willRename: {}, didCreate: {} } } }), ['callHierarchyProvider', 'workspace.fileOperations.didCreate']);
  const [hover] = CAPABILITIES.hoverProvider;
  const contents = { kind: 'markdown', value: 'heading' };
  assert.doesNotThrow(() => checkReply('hoverProvider', hover, { result: { contents, range: { start: { line: 2, character: 4 }, end: { line: 2, character: 13 } } } }));
  assert.throws(() => checkReply('hoverProvider', hover, { result: { contents, range: { start: { line: 2 }, end: { line: 2, character: 13 } } } }), /^Error: hoverProvider \(textDocument\/hover\): reply\.range\.start is not a Position with line and character$/);
  const [rename] = CAPABILITIES['workspace.fileOperations.willRename'];
  assert.throws(() => checkReply('workspace.fileOperations.willRename', rename, { result: { edits: [] } }), /workspace\.fileOperations\.willRename .*WorkspaceEdit with changes or documentChanges/);
  assert.throws(() => checkReply('documentSymbolProvider', CAPABILITIES.documentSymbolProvider[0], { result: [] }), /documentSymbolProvider .*not a non-empty array/);
  assert.throws(() => checkReply('hoverProvider', hover, { error: { code: -32601, message: 'textDocument/hover is not handled' } }), /hoverProvider \(textDocument\/hover\) answered an error/);
});
