import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

// Every capability portable-doc lsp advertises in initialize answers a sample request with the LSP shape a client
// expects. A capability with no row in ROWS fails, so a new feature adds its row here.

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

// --- A small checker for the LSP types the server answers with; each throws naming where the shape is wrong.
const fail = (where, what) => {
  throw new Error(`${where}: ${what}`);
};
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const uint = (v, where) => (Number.isInteger(v) && v >= 0) || fail(where, `not a non-negative integer: ${JSON.stringify(v)}`);
const string = (v, where) => typeof v === 'string' || fail(where, `not a string: ${JSON.stringify(v)}`);
const object = (v, where) => isObject(v) || fail(where, `not an object: ${JSON.stringify(v)}`);
const list = (v, where, each, some = true) => {
  if (!Array.isArray(v)) fail(where, `not an array: ${JSON.stringify(v)}`);
  if (some && !v.length) fail(where, 'an empty array for a sample that has something to answer');
  v.forEach((x, i) => each(x, `${where}[${i}]`));
};
export const shapes = {
  position: (v, w) => (object(v, w), uint(v.line, `${w}.line`), uint(v.character, `${w}.character`)),
  range: (v, w) => (object(v, w), shapes.position(v.start, `${w}.start`), shapes.position(v.end, `${w}.end`)),
  location: (v, w) => (object(v, w), string(v.uri, `${w}.uri`), shapes.range(v.range, `${w}.range`)),
  textEdit: (v, w) => (object(v, w), shapes.range(v.range, `${w}.range`), string(v.newText, `${w}.newText`)),
  textEdits: (v, w) => list(v, w, shapes.textEdit),
  workspaceEdit(v, w) {
    object(v, w);
    if (v.changes === undefined && v.documentChanges === undefined) fail(w, 'a WorkspaceEdit with neither changes nor documentChanges');
    if (v.changes !== undefined) {
      object(v.changes, `${w}.changes`);
      if (!Object.keys(v.changes).length) fail(`${w}.changes`, 'no document changed');
      for (const [uri, edits] of Object.entries(v.changes)) shapes.textEdits(edits, `${w}.changes[${uri}]`);
    }
    if (v.documentChanges !== undefined) {
      list(v.documentChanges, `${w}.documentChanges`, (d, dw) => {
        object(d, dw);
        if (d.kind !== undefined) return string(d.kind, `${dw}.kind`);
        string(d.textDocument?.uri, `${dw}.textDocument.uri`);
        shapes.textEdits(d.edits, `${dw}.edits`);
      });
    }
  },
  diagnostic(v, w) {
    object(v, w);
    shapes.range(v.range, `${w}.range`);
    string(v.message, `${w}.message`);
    if (v.severity !== undefined && ![1, 2, 3, 4].includes(v.severity)) fail(`${w}.severity`, `not 1-4: ${v.severity}`);
  },
  selectionRange(v, w) {
    object(v, w);
    shapes.range(v.range, `${w}.range`);
    if (v.parent !== undefined) shapes.selectionRange(v.parent, `${w}.parent`);
  },
  documentSymbol(v, w) {
    object(v, w);
    string(v.name, `${w}.name`);
    uint(v.kind, `${w}.kind`);
    shapes.range(v.range, `${w}.range`);
    shapes.range(v.selectionRange, `${w}.selectionRange`);
    if (v.children !== undefined) list(v.children, `${w}.children`, shapes.documentSymbol, false);
  },
  report(v, w) {
    object(v, w);
    if (v.kind === 'unchanged') return string(v.resultId, `${w}.resultId`);
    if (v.kind !== 'full') fail(`${w}.kind`, `neither full nor unchanged: ${JSON.stringify(v.kind)}`);
    list(v.items, `${w}.items`, shapes.diagnostic, false);
  },
};

// --- The sample workspace: a folder with a guide that links within itself and to another doc, and a config that
// turns on tidy-on-save, so willSaveWaitUntil is advertised too.
const link = (text, href) => `{ "type": "text", "value": "${text}", "marks": [{ "type": "link", "href": "${href}" }] }`;
const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "id": "setup", "text": "Setup" },',
  '    { "type": "heading", "level": 4, "text": "Fees" },',
  `    { "type": "paragraph", "content": [${link('Read setup', '#setup')}] },`,
  `    { "type": "paragraph", "content": [${link('Elsewhere', './other.json#start')}] },`,
  '    {',
  '      "type": "callout",',
  '      "text": "Pay at the harbour office."',
  '    }',
  '  ]',
  '}',
];
const guide = rows.join('\n');
const other = '{ "blocks": [{ "type": "heading", "level": 2, "text": "Start" }, { "type": "heading", "level": 4, "text": "Deep" }] }\n';
/** The position just inside the first `needle` on line `line`. */
const at = (line, needle) => ({ line, character: rows[line].indexOf(needle) + 2 });
const whole = { start: { line: 0, character: 0 }, end: { line: rows.length - 1, character: 1 } };

/**
 * One row per advertised capability: `ask(lsp, uris)` sends its sample and gives the reply's result, `shape(result, where)`
 * throws when it is not the LSP type the method answers with. A `hint` row names a capability that only tells
 * the client something (no request of its own), with what covers it.
 */
export const ROWS = {
  textDocumentSync: {
    ask: (lsp, u) => lsp.notifyThen({ method: 'textDocument/didChange', params: { textDocument: { uri: u.guide, version: 2 }, contentChanges: [{ text: guide }] } }, u.guide),
    shape: (r, w) => (object(r, w), string(r.uri, `${w}.uri`), list(r.diagnostics, `${w}.diagnostics`, shapes.diagnostic)),
  },
  'textDocumentSync.openClose': {
    ask: (lsp, u) => lsp.notifyThen({ method: 'textDocument/didOpen', params: { textDocument: { uri: u.notes, languageId: 'json', version: 1, text: other } } }, u.notes),
    shape: (r, w) => (object(r, w), list(r.diagnostics, `${w}.diagnostics`, shapes.diagnostic)),
  },
  'textDocumentSync.willSaveWaitUntil': { ask: (lsp, u) => lsp.ask('textDocument/willSaveWaitUntil', { textDocument: { uri: u.guide }, reason: 1 }), shape: shapes.textEdits },
  diagnosticProvider: { ask: (lsp, u) => lsp.ask('textDocument/diagnostic', { textDocument: { uri: u.closed } }), shape: shapes.report },
  'diagnosticProvider.interFileDependencies': { hint: 'a hint to the client; the dead-link diagnostics that cross files come with textDocumentSync' },
  'diagnosticProvider.workspaceDiagnostics': {
    ask: (lsp) => lsp.ask('workspace/diagnostic', { previousResultIds: [] }),
    shape: (r, w) => (object(r, w), list(r.items, `${w}.items`, (x, xw) => (shapes.report(x, xw), string(x.uri, `${xw}.uri`), x.version === null || uint(x.version, `${xw}.version`)))),
  },
  hoverProvider: {
    ask: (lsp, u) => lsp.ask('textDocument/hover', { textDocument: { uri: u.guide }, position: at(7, '"callout"') }),
    shape: (r, w) => {
      object(r, w);
      if (isObject(r.contents)) string(r.contents.value, `${w}.contents.value`), string(r.contents.kind, `${w}.contents.kind`);
      else if (!Array.isArray(r.contents)) string(r.contents, `${w}.contents`);
      if (r.range !== undefined) shapes.range(r.range, `${w}.range`);
    },
  },
  codeActionProvider: {
    ask: (lsp, u) => lsp.ask('textDocument/codeAction', { textDocument: { uri: u.guide }, range: { start: { line: 3, character: 0 }, end: { line: 3, character: 0 } }, context: { diagnostics: [] } }),
    shape: (r, w, caps) => {
      list(r, w, (a, aw) => (object(a, aw), string(a.title, `${aw}.title`), string(a.kind, `${aw}.kind`), shapes.workspaceEdit(a.edit, `${aw}.edit`)));
      for (const kind of caps.codeActionProvider.codeActionKinds ?? []) if (!r.some((a) => a.kind === kind)) fail(w, `no action of the advertised kind ${kind}`);
    },
  },
  completionProvider: {
    ask: (lsp, u) => lsp.ask('textDocument/completion', { textDocument: { uri: u.guide }, position: { line: 2, character: rows[2].indexOf('"heading"') + 1 } }),
    shape: (r, w) => {
      const items = Array.isArray(r) ? r : (object(r, w), typeof r.isIncomplete === 'boolean' || fail(`${w}.isIncomplete`, 'not a boolean'), r.items);
      list(items, `${w}.items`, (i, iw) => (object(i, iw), string(i.label, `${iw}.label`), i.textEdit === undefined || shapes.textEdit(i.textEdit, `${iw}.textEdit`)));
    },
  },
  documentSymbolProvider: { ask: (lsp, u) => lsp.ask('textDocument/documentSymbol', { textDocument: { uri: u.guide } }), shape: (r, w) => list(r, w, shapes.documentSymbol) },
  definitionProvider: {
    ask: (lsp, u) => lsp.ask('textDocument/definition', { textDocument: { uri: u.guide }, position: at(4, '"#setup"') }),
    shape: (r, w) => (Array.isArray(r) ? list(r, w, shapes.location) : shapes.location(r, w)),
  },
  referencesProvider: {
    ask: (lsp, u) => lsp.ask('textDocument/references', { textDocument: { uri: u.guide }, position: at(2, '"setup"'), context: { includeDeclaration: true } }),
    shape: (r, w) => list(r, w, shapes.location),
  },
  renameProvider: {
    ask: (lsp, u) => lsp.ask('textDocument/rename', { textDocument: { uri: u.guide }, position: at(2, '"setup"'), newName: 'install' }),
    shape: shapes.workspaceEdit,
  },
  'renameProvider.prepareProvider': {
    ask: (lsp, u) => lsp.ask('textDocument/prepareRename', { textDocument: { uri: u.guide }, position: at(2, '"setup"') }),
    shape: (r, w) => (object(r, w), r.start ? shapes.range(r, w) : r.defaultBehavior === true || (shapes.range(r.range, `${w}.range`), string(r.placeholder, `${w}.placeholder`))),
  },
  documentFormattingProvider: { ask: (lsp, u) => lsp.ask('textDocument/formatting', { textDocument: { uri: u.guide }, options: { tabSize: 2, insertSpaces: true } }), shape: shapes.textEdits },
  documentRangeFormattingProvider: {
    ask: (lsp, u) => lsp.ask('textDocument/rangeFormatting', { textDocument: { uri: u.guide }, range: { start: { line: 3, character: 4 }, end: { line: 3, character: rows[3].lastIndexOf('}') + 1 } }, options: { tabSize: 2, insertSpaces: true } }),
    shape: shapes.textEdits,
  },
  foldingRangeProvider: {
    ask: (lsp, u) => lsp.ask('textDocument/foldingRange', { textDocument: { uri: u.guide } }),
    shape: (r, w) => list(r, w, (f, fw) => (object(f, fw), uint(f.startLine, `${fw}.startLine`), uint(f.endLine, `${fw}.endLine`), f.kind === undefined || string(f.kind, `${fw}.kind`))),
  },
  selectionRangeProvider: {
    ask: (lsp, u) => lsp.ask('textDocument/selectionRange', { textDocument: { uri: u.guide }, positions: [at(8, '"Pay')] }),
    shape: (r, w) => list(r, w, shapes.selectionRange),
  },
  documentLinkProvider: {
    ask: (lsp, u) => lsp.ask('textDocument/documentLink', { textDocument: { uri: u.guide } }),
    shape: (r, w) => list(r, w, (l, lw) => (object(l, lw), shapes.range(l.range, `${lw}.range`), l.target === undefined || string(l.target, `${lw}.target`))),
  },
  inlayHintProvider: {
    ask: (lsp, u) => lsp.ask('textDocument/inlayHint', { textDocument: { uri: u.guide }, range: whole }),
    shape: (r, w) =>
      list(r, w, (h, hw) => {
        object(h, hw);
        shapes.position(h.position, `${hw}.position`);
        if (Array.isArray(h.label)) list(h.label, `${hw}.label`, (p, pw) => string(p?.value, `${pw}.value`));
        else string(h.label, `${hw}.label`);
        if (h.kind !== undefined && ![1, 2].includes(h.kind)) fail(`${hw}.kind`, `not 1 or 2: ${h.kind}`);
      }),
  },
  'workspace.fileOperations.willRename': {
    ask: (lsp, u) => lsp.ask('workspace/willRenameFiles', { files: [{ oldUri: u.closed, newUri: u.moved }] }),
    shape: shapes.workspaceEdit,
  },
};

/** The capabilities `caps` advertises, by name: each present provider, each of its options set to true, each workspace file operation. */
export function advertised(caps) {
  const out = [];
  for (const [key, value] of Object.entries(caps)) {
    if (key === 'workspace') {
      for (const [sub, v] of Object.entries(value ?? {})) {
        if (sub === 'fileOperations') out.push(...Object.keys(v ?? {}).map((op) => `workspace.fileOperations.${op}`));
        else if (v) out.push(`workspace.${sub}`);
      }
      continue;
    }
    if (value === false || value === null || value === undefined) continue;
    out.push(key);
    if (isObject(value)) for (const [sub, v] of Object.entries(value)) if (v === true) out.push(`${key}.${sub}`);
  }
  return out;
}

/** The problem with `result` as the answer for capability `name`, or null. */
export function problem(name, result, caps) {
  if (result === null || result === undefined) return `${name}: answered nothing`;
  try {
    ROWS[name].shape(result, name, caps);
    return null;
  } catch (error) {
    return error.message.startsWith(name) ? error.message : `${name}: ${error.message}`;
  }
}

/** portable-doc lsp as a child over stdio: ask(method, params) for its result (an error throws), notifyThen for the diagnostics a notification makes it publish. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => (m.method === 'textDocument/publishDiagnostics' ? waiting.get(m.params.uri) : waiting.get(m.id))?.(m)));
  const wait = (key, what) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => (waiting.delete(key), reject(new Error(`${what}: no answer in 10 s`))), 10_000);
      waiting.set(key, (m) => (clearTimeout(timer), waiting.delete(key), resolve(m)));
    });
  let id = 0;
  return {
    async ask(method, params) {
      const n = ++id;
      const answer = wait(n, method);
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      const m = await answer;
      if (m.error) throw new Error(`${method}: error ${m.error.code} ${m.error.message}`);
      return m.result;
    },
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    async notifyThen(m, uri) {
      const published = wait(uri, m.method);
      this.send(m);
      return (await published).params;
    },
    kill: () => child.kill(),
  };
}

test('every capability portable-doc lsp advertises answers its sample request with the LSP shape the client expects', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-caps-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "lsp": { "onSave": ["format"] } }');
  fs.writeFileSync(path.join(dir, 'guide.json'), guide);
  fs.writeFileSync(path.join(dir, 'other.json'), other);
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const u = { guide: uri('guide.json'), notes: uri('notes.json'), closed: uri('other.json'), moved: uri('moved.json') };
  const lsp = client();
  t.after(() => (lsp.kill(), fs.rmSync(dir, { recursive: true, force: true })));

  // A client that pulls diagnostics, so the workspace's are not pushed between the samples.
  const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: { textDocument: { diagnostic: {} }, workspace: { diagnostics: {} } } });
  const caps = init.capabilities;
  const names = advertised(caps);
  assert.deepEqual(names.filter((n) => !ROWS[n]), [], 'each advertised capability needs a row in ROWS');
  lsp.send({ method: 'initialized', params: {} });
  const opened = await lsp.notifyThen({ method: 'textDocument/didOpen', params: { textDocument: { uri: u.guide, languageId: 'json', version: 1, text: guide } } }, u.guide);
  assert.ok(opened.diagnostics.length, 'the guide has a heading jump to report');

  const problems = [];
  for (const name of names) {
    if (ROWS[name].hint) continue;
    const result = await ROWS[name].ask(lsp, u).catch((error) => ({ thrown: `${name}: ${error.message}` }));
    const found = result?.thrown ?? problem(name, result, caps);
    if (found) problems.push(found);
  }
  assert.deepEqual(problems, []);
  assert.equal(await lsp.ask('shutdown', null), null);
});

test('the check fails naming the capability: one advertised with no row, a range without character, an empty answer', () => {
  assert.deepEqual(advertised({ hoverProvider: true, typeHierarchyProvider: true, foldingRangeProvider: false }).filter((n) => !ROWS[n]), ['typeHierarchyProvider']);
  assert.deepEqual(advertised({ renameProvider: { prepareProvider: true }, workspace: { fileOperations: { didCreate: {} } } }), ['renameProvider', 'renameProvider.prepareProvider', 'workspace.fileOperations.didCreate']);
  const at0 = { line: 0, character: 0 };
  assert.equal(problem('definitionProvider', { uri: 'file:///a.json', range: { start: at0, end: at0 } }), null);
  assert.equal(problem('definitionProvider', { uri: 'file:///a.json', range: { start: { line: 0 }, end: at0 } }), 'definitionProvider.range.start.character: not a non-negative integer: undefined');
  assert.match(problem('renameProvider', { edits: [] }), /^renameProvider: a WorkspaceEdit with neither changes nor documentChanges/);
  assert.match(problem('renameProvider', { documentChanges: [{ textDocument: { uri: 'file:///a.json', version: 1 }, edits: [{ range: { start: at0, end: at0 } }] }] }), /^renameProvider\.documentChanges\[0\]\.edits\[0\]\.newText/);
  assert.equal(problem('foldingRangeProvider', null), 'foldingRangeProvider: answered nothing');
  assert.match(problem('documentLinkProvider', []), /^documentLinkProvider: an empty array/);
});
