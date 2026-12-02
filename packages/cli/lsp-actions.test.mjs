import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp/moorings.json';

/** portable-doc lsp as a child: send(message), and next(id) for the reply to that request. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  const waiting = new Map();
  child.stdout.on(
    'data',
    framer((m) => {
      if (m.id === undefined) return;
      if (waiting.has(m.id)) waiting.get(m.id)(m);
      else replies.set(m.id, m);
    }),
  );
  const exited = new Promise((resolve) => child.on('exit', resolve));
  let id = 0;
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const ask = (method, params) => {
    const at = ++id;
    send({ id: at, method, params });
    return new Promise((resolve) => (replies.has(at) ? resolve(replies.get(at)) : waiting.set(at, resolve)));
  };
  const open = (text, uri = URI) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
  const stop = async () => {
    await ask('shutdown');
    send({ method: 'exit' });
    return exited;
  };
  return { ask, open, stop };
}

/** `text` with LSP text edits made, last first so each range still means the text as given. */
function applied(text, edits) {
  const starts = [0];
  for (const m of text.matchAll(/\n/g)) starts.push(m.index + 1);
  const at = (p) => starts[p.line] + p.character;
  return [...edits].sort((a, b) => at(b.range.start) - at(a.range.start)).reduce((t, e) => t.slice(0, at(e.range.start)) + e.newText + t.slice(at(e.range.end)), text);
}

const lines = (...rows) => rows.join('\n');
const doc = lines(
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Moorings" },',
  '    { "type": "heading", "level": 4, "text": "Fees" },',
  '    { "type": "paragraph", "content": [] },',
  '    { "type": "paragraph", "text": "Pay at the harbour office." },',
  '    { "src": "harbour.png", "alt": "The harbour at dusk" }',
  '  ]',
  '}',
);
const onLine = (line) => ({ textDocument: { uri: URI }, range: { start: { line, character: 0 }, end: { line, character: 0 } }, context: { diagnostics: [] } });

test('lsp code actions: a quick fix makes the h4 an h3 laid out as format writes it, removes the empty paragraph and sets a guessed type; fixAll fixes both lint problems', async () => {
  const lsp = client();
  const caps = (await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} })).result.capabilities;
  assert.deepEqual(caps.codeActionProvider.codeActionKinds, ['quickfix', 'source.fixAll']);
  assert.ok(caps.completionProvider);
  assert.equal(caps.documentSymbolProvider, true);
  lsp.open(doc);

  const jump = (await lsp.ask('textDocument/codeAction', onLine(3))).result;
  const quick = jump.find((a) => a.kind === 'quickfix');
  assert.equal(quick.diagnostics[0].code, 'heading-jump');
  const once = applied(doc, quick.edit.changes[URI]);
  assert.ok(once.includes('\n    {\n      "type": "heading",\n      "level": 3,\n      "text": "Fees"\n    },\n    { "type": "paragraph", "content": [] },'), once);
  assert.deepEqual(JSON.parse(once).blocks[1], { type: 'heading', level: 3, text: 'Fees' });
  assert.equal(JSON.parse(once).blocks.length, 5);

  const all = jump.find((a) => a.kind === 'source.fixAll');
  const fixed = JSON.parse(applied(doc, all.edit.changes[URI]));
  assert.deepEqual(fixed.blocks.map((b) => b.level ?? b.type ?? b.src), [2, 3, 'paragraph', 'harbour.png']);

  const empty = (await lsp.ask('textDocument/codeAction', onLine(4))).result.find((a) => a.kind === 'quickfix');
  assert.equal(empty.diagnostics[0].code, 'empty-paragraph');
  assert.deepEqual(JSON.parse(applied(doc, empty.edit.changes[URI])).blocks.map((b) => b.type ?? b.src), ['heading', 'heading', 'paragraph', 'harbour.png']);

  const typed = (await lsp.ask('textDocument/codeAction', onLine(6))).result.find((a) => a.kind === 'quickfix');
  assert.equal(typed.title, 'Set type to "image"');
  assert.deepEqual(JSON.parse(applied(doc, typed.edit.changes[URI])).blocks[4], { type: 'image', src: 'harbour.png', alt: 'The harbour at dusk' });

  const only = (await lsp.ask('textDocument/codeAction', { ...onLine(3), context: { diagnostics: [], only: ['source'] } })).result;
  assert.deepEqual(only.map((a) => a.kind), ['source.fixAll']);
  assert.equal(await lsp.stop(), 0);
});

test('lsp completion: block types and aliases in a "type" value, a callout\'s missing fields at a key', async () => {
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  const half = lines('{', '  "blocks": [', '    { "type": "ca', '  ]', '}');
  lsp.open(half);
  const types = (await lsp.ask('textDocument/completion', { textDocument: { uri: URI }, position: { line: 2, character: 17 } })).result.items;
  const labels = types.map((i) => i.label);
  for (const name of ['callout', 'card']) assert.ok(labels.includes(name), labels.join(' '));
  assert.ok(!labels.includes('paragraph'));
  assert.equal(types.find((i) => i.label === 'callout').detail, 'widget');
  assert.deepEqual(types.find((i) => i.label === 'card').textEdit.range, { start: { line: 2, character: 15 }, end: { line: 2, character: 17 } });

  const row = '    { "type": "callout", "text": "Pay at the harbour office.",  }';
  const uri = 'file:///tmp/portable-doc-lsp/callout.json';
  lsp.open(lines('{', '  "blocks": [', row, '  ]', '}'), uri);
  const fields = (await lsp.ask('textDocument/completion', { textDocument: { uri }, position: { line: 2, character: row.lastIndexOf('}') } })).result.items;
  const names = fields.map((i) => i.label);
  assert.ok(names.includes('tone'), names.join(' '));
  assert.ok(!names.includes('text') && !names.includes('type'));
  assert.equal(fields.find((i) => i.label === 'tone').insertText, '"tone": ');
  assert.equal(await lsp.stop(), 0);
});

test('lsp documentSymbol: the headings as an outline, an h3 under its h2, each at its block\'s range', async () => {
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  const outlined = lines(
    '{',
    '  "blocks": [',
    '    { "type": "heading", "level": 2, "text": "Moorings" },',
    '    { "type": "heading", "level": 3, "text": "Fees" },',
    '    { "type": "h2", "text": "Tides" }',
    '  ]',
    '}',
  );
  lsp.open(outlined);
  const symbols = (await lsp.ask('textDocument/documentSymbol', { textDocument: { uri: URI } })).result;
  assert.deepEqual(symbols.map((s) => [s.name, s.detail, s.children.map((c) => c.name)]), [['Moorings', 'h2', ['Fees']], ['Tides', 'h2', []]]);
  assert.deepEqual(symbols[0].children[0].range, { start: { line: 3, character: 4 }, end: { line: 3, character: 53 } });
  assert.equal(await lsp.stop(), 0);
});
