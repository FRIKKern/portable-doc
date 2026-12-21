import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';
import { references } from './lsp-navigate.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp/guide.json';
const OTHER = 'file:///tmp/portable-doc-lsp/other.json';

/** portable-doc lsp as a child: send(message), next(predicate) for the next message it sends that matches, and its exit. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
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

const link = (text, href) => `{ "type": "text", "value": "${text}", "marks": [{ "type": "link", "href": "${href}" }] }`;
const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "id": "setup", "text": "Setup" },',
  `    { "type": "paragraph", "content": [{ "type": "text", "value": "Read " }, ${link('setup', '#setup')}] },`,
  '    { "type": "heading", "level": 2, "id": "usage", "text": "Usage" },',
  `    { "type": "paragraph", "content": [${link('Back to setup', '#setup')}] },`,
  `    { "type": "paragraph", "content": [${link('Elsewhere', './other.json#start')}] }`,
  '  ]',
  '}',
];
const other = ['{', '  "blocks": [', '    { "type": "paragraph", "text": "Intro" },', '    { "type": "heading", "level": 2, "text": "Start" }', '  ]', '}'];
/** The position just inside the first `needle` on line `line`. */
const at = (line, needle) => ({ line, character: rows[line].indexOf(needle) + 2 });
const doc = { textDocument: { uri: URI } };

test('lsp follows a #link to its heading, lists the links to a block, and renames its id with every #link to it', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  assert.equal(init.result.capabilities.definitionProvider, true);
  assert.equal(init.result.capabilities.referencesProvider, true);
  assert.deepEqual(init.result.capabilities.renameProvider, { prepareProvider: true });
  lsp.send({ method: 'initialized', params: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version: 1, text: rows.join('\n') } } });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: OTHER, languageId: 'json', version: 1, text: other.join('\n') } } });

  const def = await lsp.ask('textDocument/definition', { ...doc, position: at(3, '"#setup"') });
  assert.equal(def.result.uri, URI);
  assert.deepEqual([def.result.range.start, def.result.range.end.line], [{ line: 2, character: 4 }, 2]);
  const there = await lsp.ask('textDocument/definition', { ...doc, position: at(6, '"./other.json#start"') });
  assert.equal(there.result.uri, OTHER);
  assert.equal(there.result.range.start.line, 3, 'the heading whose anchor is #start in the other doc');
  assert.equal((await lsp.ask('textDocument/definition', { ...doc, position: { line: 2, character: 10 } })).result, null);

  const refs = await lsp.ask('textDocument/references', { ...doc, position: at(2, '"setup"'), context: { includeDeclaration: false } });
  assert.deepEqual(refs.result.map((r) => [r.uri, r.range.start.line]), [[URI, 3], [URI, 5]]);
  const withId = await lsp.ask('textDocument/references', { ...doc, position: at(5, '"#setup"'), context: { includeDeclaration: true } });
  assert.deepEqual(withId.result.map((r) => r.range.start.line), [2, 3, 5]);

  const prepared = await lsp.ask('textDocument/prepareRename', { ...doc, position: at(5, '"#setup"') });
  assert.equal(prepared.result.placeholder, 'setup');
  assert.equal(prepared.result.range.start.line, 5);

  const renamed = await lsp.ask('textDocument/rename', { ...doc, position: at(2, '"setup"'), newName: 'install' });
  const edits = renamed.result.changes[URI];
  assert.deepEqual(edits.map((e) => [e.range.start.line, e.newText]), [[2, '"install"'], [3, '"#install"'], [5, '"#install"']]);
  const start = rows[2].indexOf('"setup"');
  assert.deepEqual(edits[0].range, { start: { line: 2, character: start }, end: { line: 2, character: start + '"setup"'.length } });

  const used = await lsp.ask('textDocument/rename', { ...doc, position: at(3, '"#setup"'), newName: 'usage' });
  assert.equal(used.result, undefined);
  assert.match(used.error.message, /id .*usage.* is already used/);
  const bad = await lsp.ask('textDocument/rename', { ...doc, position: at(2, '"setup"'), newName: 'two words' });
  assert.match(bad.error.message, /not a valid id/);

  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('references resolve each link once: 2,000 links to one heading among 2,000 with the same words answer in linear time', { timeout: LSP_TIMEOUT_MS }, () => {
  const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'x', marks: [{ type: 'link', href }] }] });
  const blocks = [];
  for (let i = 0; i < 2000; i++) blocks.push({ type: 'heading', level: 2, text: 'a' }, linked('#a-2000'), linked(i % 2 ? '#nope' : '#a'));
  const rows = blocks.map((b) => JSON.stringify(b));
  const text = `{"blocks": [\n${rows.join(',\n')}\n]}\n`;
  // On the first #a-2000 link: line 2 (the opening line, then the first heading).
  const position = { line: 2, character: rows[1].indexOf('"#a-2000"') + 2 };
  const found = underBudget(1000, () => references(text, URI, position));
  assert.equal(found.length, 2000, 'every #a-2000 link, and no #a or #nope link');
  assert.ok(found.every((r) => (r.range.start.line - 2) % 3 === 0));
});
