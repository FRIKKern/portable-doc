// Every capability portable-doc lsp advertises in its initialize reply answers a sample request, with
// the shape the LSP type asks. ROWS maps each capability to its method and sample params; a capability
// with no row fails, so a new feature adds one. The checkers below are small on purpose: they hold what
// an editor reads (ranges with line and character, WorkspaceEdits with changes or documentChanges, ...).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

const bad = (where, what) => {
  throw new Error(`${where} ${what}`);
};
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const object = (v, w) => isObject(v) || bad(w, 'is not an object');
const uint = (v, w) => (Number.isInteger(v) && v >= 0) || bad(w, 'is not an unsigned integer');
const string = (v, w) => typeof v === 'string' || bad(w, 'is not a string');
const bool = (v, w) => typeof v === 'boolean' || bad(w, 'is not a boolean');
const optional = (check) => (v, w) => v === undefined || check(v, w);
// A list, empty or not; `some` asks for at least one item, as a sample's top-level answer must have.
const list = (each, { some = false } = {}) => (v, w) => {
  if (!Array.isArray(v)) bad(w, 'is not an array');
  if (some && !v.length) bad(w, 'is empty');
  v.forEach((x, i) => each(x, `${w}[${i}]`));
};
const some = (each) => list(each, { some: true });
const fields = (shape) => (v, w) => {
  object(v, w);
  for (const [key, check] of Object.entries(shape)) check(v[key], `${w}.${key}`);
};

const position = fields({ line: uint, character: uint });
const range = fields({ start: position, end: position });
const location = fields({ uri: string, range });
const textEdit = fields({ range, newText: string });
const diagnostic = fields({
  range,
  message: string,
  severity: optional((v, w) => ([1, 2, 3, 4].includes(v) || bad(w, 'is not 1 to 4'))),
  code: optional((v, w) => (typeof v === 'string' || Number.isInteger(v) || bad(w, 'is not a string or integer'))),
  codeDescription: optional(fields({ href: string })),
  source: optional(string),
});
const workspaceEdit = (v, w) => {
  object(v, w);
  if (v.documentChanges !== undefined) return some(fields({ textDocument: fields({ uri: string }), edits: some(textEdit) }))(v.documentChanges, `${w}.documentChanges`);
  object(v.changes, `${w}.changes (or documentChanges)`);
  const uris = Object.keys(v.changes);
  if (!uris.length) bad(`${w}.changes`, 'is empty');
  for (const uri of uris) some(textEdit)(v.changes[uri], `${w}.changes[${JSON.stringify(uri)}]`);
};
const markup = (v, w) => (typeof v === 'string' ? true : Array.isArray(v) ? list(markup)(v, w) : fields(v.kind ? { kind: string, value: string } : { language: string, value: string })(v, w));
const fullReport = fields({ kind: (v, w) => v === 'full' || bad(w, 'is not "full"'), items: list(diagnostic) });
const symbol = (v, w) => fields({ name: string, kind: (k, at) => (Number.isInteger(k) && k >= 1 && k <= 26) || bad(at, 'is not a SymbolKind'), range, selectionRange: range, children: optional(list(symbol)) })(v, w);
const selection = (v, w) => fields({ range, parent: optional(selection) })(v, w);

// A sample workspace: main.json, open, has a heading jump, an id, a #link to it and a link to other.json;
// other.json, on disk only, has a block with no type. portable-doc.json asks to format on save.
const LINES = [
  '{',
  '  "title": "Harbour",',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Moorings", "id": "moorings" },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "the moorings", "marks": [{ "type": "link", "href": "#moorings" }] }] },',
  '    { "type": "heading", "level": 4, "text": "Fees" },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "other", "marks": [{ "type": "link", "href": "./other.json" }] }] }',
  '  ]',
  '}',
  '',
];
const MAIN = LINES.join('\n');
const at = (line, needle, after = 1) => ({ line, character: LINES[line].indexOf(needle) + after });
const end = { line: LINES.length - 1, character: 0 };

/** The rows: capability → { method, params(uri) } for a request, or { notify, params(uri), until(uri) } for a notification and the message it brings; `shape` checks the result. */
const ROWS = {
  textDocumentSync: {
    notify: 'textDocument/didChange',
    params: (u) => ({ textDocument: { uri: u.main, version: 2 }, contentChanges: [{ text: MAIN }] }),
    until: (u) => (m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === u.main,
    shape: fields({ uri: string, diagnostics: some(diagnostic) }),
  },
  'textDocumentSync.willSaveWaitUntil': { method: 'textDocument/willSaveWaitUntil', params: (u) => ({ textDocument: { uri: u.main }, reason: 1 }), shape: some(textEdit) },
  diagnosticProvider: { method: 'textDocument/diagnostic', params: (u) => ({ textDocument: { uri: u.other } }), shape: (v, w) => (fullReport(v, w), some(diagnostic)(v.items, `${w}.items`)) },
  'diagnosticProvider.workspaceDiagnostics': {
    method: 'workspace/diagnostic',
    params: () => ({ previousResultIds: [] }),
    shape: fields({ items: some((v, w) => (fullReport(v, w), fields({ uri: string, version: (n, x) => n === null || uint(n, x) })(v, w))) }),
  },
  hoverProvider: { method: 'textDocument/hover', params: (u) => ({ textDocument: { uri: u.main }, position: at(3, '"heading"', 2) }), shape: fields({ contents: markup, range: optional(range) }) },
  codeActionProvider: {
    method: 'textDocument/codeAction',
    params: (u) => ({ textDocument: { uri: u.main }, range: { start: { line: 0, character: 0 }, end }, context: { diagnostics: [] } }),
    shape: some(fields({ title: string, kind: optional(string), isPreferred: optional(bool), diagnostics: optional(list(diagnostic)), edit: optional(workspaceEdit) })),
  },
  completionProvider: {
    method: 'textDocument/completion',
    params: (u) => ({ textDocument: { uri: u.main }, position: at(5, '"heading"', 1) }),
    shape: fields({ isIncomplete: bool, items: some(fields({ label: string, kind: optional(uint), detail: optional(string), textEdit: optional(textEdit) })) }),
  },
  documentSymbolProvider: { method: 'textDocument/documentSymbol', params: (u) => ({ textDocument: { uri: u.main } }), shape: some(symbol) },
  definitionProvider: { method: 'textDocument/definition', params: (u) => ({ textDocument: { uri: u.main }, position: at(4, '#moorings', 2) }), shape: (v, w) => (Array.isArray(v) ? some(location)(v, w) : location(v, w)) },
  referencesProvider: { method: 'textDocument/references', params: (u) => ({ textDocument: { uri: u.main }, position: at(3, '"moorings"', 2), context: { includeDeclaration: true } }), shape: some(location) },
  documentHighlightProvider: { method: 'textDocument/documentHighlight', params: (u) => ({ textDocument: { uri: u.main }, position: at(4, '#moorings', 2) }), shape: some(fields({ range, kind: optional((v, w) => ([1, 2, 3].includes(v) || bad(w, 'is not 1 to 3'))) })) },
  linkedEditingRangeProvider: { method: 'textDocument/linkedEditingRange', params: (u) => ({ textDocument: { uri: u.main }, position: at(3, '"moorings"', 2) }), shape: fields({ ranges: some(range), wordPattern: optional(string) }) },
  renameProvider: { method: 'textDocument/rename', params: (u) => ({ textDocument: { uri: u.main }, position: at(3, '"moorings"', 2), newName: 'berths' }), shape: workspaceEdit },
  'renameProvider.prepareProvider': { method: 'textDocument/prepareRename', params: (u) => ({ textDocument: { uri: u.main }, position: at(3, '"moorings"', 2) }), shape: (v, w) => (isObject(v) && 'start' in v ? range(v, w) : fields({ range, placeholder: string })(v, w)) },
  documentFormattingProvider: { method: 'textDocument/formatting', params: (u) => ({ textDocument: { uri: u.main }, options: { tabSize: 2, insertSpaces: true } }), shape: some(textEdit) },
  documentRangeFormattingProvider: {
    method: 'textDocument/rangeFormatting',
    params: (u) => ({ textDocument: { uri: u.main }, range: { start: at(5, '{', 0), end: { line: 5, character: LINES[5].length - 1 } }, options: { tabSize: 2, insertSpaces: true } }),
    shape: some(textEdit),
  },
  foldingRangeProvider: { method: 'textDocument/foldingRange', params: (u) => ({ textDocument: { uri: u.main } }), shape: some(fields({ startLine: uint, endLine: uint, kind: optional(string) })) },
  selectionRangeProvider: { method: 'textDocument/selectionRange', params: (u) => ({ textDocument: { uri: u.main }, positions: [at(3, 'Moorings')] }), shape: some(selection) },
  documentLinkProvider: { method: 'textDocument/documentLink', params: (u) => ({ textDocument: { uri: u.main } }), shape: some(fields({ range, target: optional(string) })) },
  inlayHintProvider: {
    method: 'textDocument/inlayHint',
    params: (u) => ({ textDocument: { uri: u.main }, range: { start: { line: 0, character: 0 }, end } }),
    shape: some(fields({ position, label: (v, w) => (typeof v === 'string' ? true : some(fields({ value: string }))(v, w)), paddingLeft: optional(bool) })),
  },
  semanticTokensProvider: {
    method: 'textDocument/semanticTokens/full',
    params: (u) => ({ textDocument: { uri: u.main } }),
    shape: fields({ resultId: optional(string), data: (v, w) => (some(uint)(v, w), v.length % 5 === 0 || bad(w, 'is not in groups of five')) }),
  },
  workspaceSymbolProvider: {
    method: 'workspace/symbol',
    params: () => ({ query: 'moor' }),
    shape: some(fields({ name: string, kind: (k, at) => (Number.isInteger(k) && k >= 1 && k <= 26) || bad(at, 'is not a SymbolKind'), location, containerName: optional(string) })),
  },
  codeLensProvider: { method: 'textDocument/codeLens', params: (u) => ({ textDocument: { uri: u.main } }), shape: some(fields({ range, command: fields({ title: string, command: string }) })) },
  executeCommandProvider: { method: 'workspace/executeCommand', params: (u) => ({ command: 'portable-doc.copyLink', arguments: [u.main, at(3, 'Moorings')] }), shape: (v, w) => (string(v, w), v === './main.json#moorings' || bad(w, 'is not ./main.json#moorings')) },
  'workspace.fileOperations.willRename': { method: 'workspace/willRenameFiles', params: (u) => ({ files: [{ oldUri: u.other, newUri: u.renamed }] }), shape: workspaceEdit },
};

// Options that name a request of their own, so each needs a row too.
const OWN_REQUEST = ['workspaceDiagnostics', 'prepareProvider', 'willSaveWaitUntil', 'resolveProvider'];

/** The capabilities an initialize reply advertises, by row name: each provider, each option naming its own request, each workspace feature. */
function advertised(capabilities) {
  const out = [];
  for (const [key, value] of Object.entries(capabilities)) {
    if (key === 'workspace') {
      for (const [w, v] of Object.entries(value ?? {})) {
        if (w !== 'fileOperations') out.push(`workspace.${w}`);
        else for (const op of Object.keys(v ?? {})) out.push(`workspace.fileOperations.${op}`);
      }
      continue;
    }
    if (value === false || value === null || value === undefined) continue;
    out.push(key);
    if (isObject(value)) for (const o of OWN_REQUEST) if (value[o] === true) out.push(`${key}.${o}`);
  }
  return out;
}

/** Each advertised capability's problem, as `<capability> (<method>): <what>`; none when every one answers its sample with the right shape. */
async function audit(capabilities, rows, lsp, uris) {
  const problems = [];
  for (const name of advertised(capabilities)) {
    const row = rows[name];
    if (!row) {
      problems.push(`${name}: advertised but has no row in ROWS, so nothing checks it answers`);
      continue;
    }
    const method = row.method ?? row.notify;
    const reply = row.notify ? { result: (await lsp.notify(row.notify, row.params(uris), row.until(uris))).params } : await lsp.ask(method, row.params(uris));
    try {
      if (reply.error) bad('the request', `failed: ${reply.error.message}`);
      if (reply.result === null || reply.result === undefined) bad('result', 'is null: the sample got no answer');
      row.shape(reply.result, 'result');
    } catch (error) {
      problems.push(`${name} (${method}): ${error.message}`);
    }
  }
  return problems;
}

/** portable-doc lsp as a child: ask(method, params) for its reply, notify(method, params, match) for the next message matching. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const seen = [];
  const waiting = [];
  const settle = () => {
    for (const w of [...waiting]) {
      const i = seen.findIndex(w.match);
      if (i !== -1) waiting.splice(waiting.indexOf(w), 1), w.resolve(seen.splice(i, 1)[0]);
    }
  };
  child.stdout.on('data', framer((m) => (seen.push(m), settle())));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const next = (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle()));
  let id = 0;
  return {
    send,
    ask: (method, params) => {
      const n = `cap-${++id}`;
      send({ id: n, method, params });
      return next((m) => m.id === n && m.method === undefined);
    },
    notify: (method, params, match) => {
      seen.length = 0;
      send({ method, params });
      return next(match);
    },
    exited,
  };
}

test('every capability portable-doc lsp advertises answers its sample request with a reply of the LSP shape', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-caps-')));
  const lsp = client();
  try {
    fs.writeFileSync(path.join(dir, 'main.json'), MAIN);
    fs.writeFileSync(path.join(dir, 'other.json'), '{\n  "blocks": [\n    { "text": "A block with no type" }\n  ]\n}\n');
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "lsp": { "onSave": ["format"] } }');
    const uri = (name) => pathToFileURL(path.join(dir, name)).href;
    const uris = { main: uri('main.json'), other: uri('other.json'), renamed: uri('harbour-notes.json') };
    const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    const { capabilities } = init.result;
    lsp.send({ method: 'initialized', params: {} });
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uris.main, languageId: 'json', version: 1, text: MAIN } } });
    const names = advertised(capabilities);
    assert.deepEqual(Object.keys(ROWS).filter((row) => !names.includes(row)), [], 'every row is a capability the server advertises');
    assert.deepEqual(await audit(capabilities, ROWS, lsp, uris), []);
    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a capability with no row, or a reply whose range lacks character, fails naming the capability', { timeout: LSP_TIMEOUT_MS }, async () => {
  const replies = {
    'textDocument/hover': { result: { contents: { kind: 'markdown', value: 'heading' }, range: { start: { line: 3 }, end: { line: 3, character: 9 } } } },
    'textDocument/foldingRange': { result: [{ startLine: 3, endLine: 5 }] },
  };
  const fake = { ask: async (method) => replies[method], notify: async () => ({}) };
  const problems = await audit({ hoverProvider: true, foldingRangeProvider: true, colorProvider: true }, ROWS, fake, { main: 'file:///main.json' });
  assert.deepEqual(problems, ['hoverProvider (textDocument/hover): result.range.start.character is not an unsigned integer', 'colorProvider: advertised but has no row in ROWS, so nothing checks it answers']);
  assert.deepEqual(advertised({ renameProvider: { prepareProvider: true }, workspace: { fileOperations: { willRename: {} } } }), ['renameProvider', 'renameProvider.prepareProvider', 'workspace.fileOperations.willRename']);
});
