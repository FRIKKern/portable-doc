// portable-doc lsp's list-table conversions (lsp-list-table.js), over the stdio server: Convert to table splits
// each item at its separator into cells, marks and links kept, a labels-like first item becoming the head;
// Convert to list gives the bold-first list back; the block id is kept, each result validates, and a list
// with nested items is not offered the action.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-list-table/terms.json';

/** portable-doc lsp as a child: request(method, params) for its reply, open(text), and stop() for its exit code. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  child.stdout.on('data', framer((m) => m.id !== undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  let version = 0;
  return {
    request,
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version: ++version, text } } }),
    change: (text) => send({ method: 'textDocument/didChange', params: { textDocument: { uri: URI, version: ++version }, contentChanges: [{ text }] } }),
    stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited),
  };
}

/** `text` with one workspace edit's change to URI applied. */
function apply(text, edit) {
  const [{ range, newText }] = edit.changes[URI];
  const starts = [0];
  for (const m of text.matchAll(/\n/g)) starts.push(m.index + 1);
  const at = (p) => starts[p.line] + p.character;
  return text.slice(0, at(range.start)) + newText + text.slice(at(range.end));
}

/** The cursor on the first line holding `needle`, at it. */
function at(text, needle) {
  const lines = text.split('\n');
  const line = lines.findIndex((l) => l.includes(needle));
  assert.ok(line >= 0, `no line holds ${needle}`);
  const position = { line, character: lines[line].indexOf(needle) };
  return { range: { start: position, end: position } };
}

const words = (value) => ({ type: 'text', value });
const strong = (...children) => ({ type: 'strong', children });
const em = (...children) => ({ type: 'em', children });
const link = (href, ...children) => ({ type: 'link', href, children });
// Bold-first items, as Convert to list writes them.
const TERMS = [
  [strong(words('API')), words(' — the '), em(words('interface'))],
  [strong(words('Fence')), words(' — a '), link('https://example.com/fences', words('source scan'))],
  [strong(words('Stamp')), words(' — a hash of the pack')],
];
const NESTED = { type: 'list', items: ['Alpha — one', { text: 'Beta — two', children: [{ type: 'list', items: ['child'] }] }] };
const LABELS = { type: 'list', items: ['Name — Meaning', 'gloss — a short note', 'lemma — a head word'] };
const DOC = (list) => `${JSON.stringify({ blocks: [{ type: 'heading', level: 1, content: [words('Terms')] }, list, NESTED, LABELS] }, null, 2)}\n`;

test('Convert to table and Convert to list turn a separator-split list into a table and back, keeping marks and the id', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  const start = DOC({ type: 'list', id: 'terms', items: TERMS });
  lsp.open(start);
  const actions = async (text, needle) => {
    const reply = await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, ...at(text, needle), context: { diagnostics: [] } });
    return reply.result.filter((a) => /^Convert to (table|list)/.test(a.title));
  };
  const applied = (text, action) => {
    const doc = JSON.parse(apply(text, action.edit));
    assert.ok(validate(doc).ok, `${action.title} gives a doc that validates`);
    return doc;
  };

  const onList = await actions(start, '"interface"');
  assert.deepEqual(onList.map((a) => [a.title, a.kind]), [['Convert to table', 'refactor.rewrite.list.table'], ['Convert to table with head', 'refactor.rewrite.list.table']]);
  const tabled = apply(start, onList[0].edit);
  const table = applied(start, onList[0]).blocks[1];
  assert.deepEqual(table, {
    type: 'table',
    id: 'terms',
    rows: [
      [[strong(words('API'))], [words('the '), em(words('interface'))]],
      [[strong(words('Fence'))], [words('a '), link('https://example.com/fences', words('source scan'))]],
      [[strong(words('Stamp'))], [words('a hash of the pack')]],
    ],
  });
  assert.equal(JSON.stringify(applied(start, onList[0]), null, 2), tabled.trimEnd(), 'the table is laid out as format writes it');
  const headed = applied(start, onList[1]).blocks[1];
  assert.deepEqual([headed.head, headed.rows.length], [table.rows[0], 2], 'with head, the first item is the head row');

  lsp.change(tabled);
  const onTable = await actions(tabled, '"a hash of the pack"');
  assert.deepEqual(onTable.map((a) => [a.title, a.kind]), [['Convert to list', 'refactor.rewrite.table.list']]);
  assert.deepEqual(applied(tabled, onTable[0]).blocks[1], { type: 'list', id: 'terms', items: TERMS }, 'Convert to list gives the bold-first list back');

  assert.deepEqual(await actions(tabled, '"Beta — two"'), [], 'a list with nested items is not offered the action');
  assert.deepEqual(await actions(tabled, '"child"'), [], 'nor is a list nested in an item');
  const onLabels = await actions(tabled, '"Name — Meaning"');
  assert.deepEqual(onLabels.map((a) => a.title), ['Convert to table'], 'labels-like parts make the head without asking');
  const labelled = applied(tabled, onLabels[0]).blocks[3];
  assert.deepEqual(labelled.head, [[words('Name')], [words('Meaning')]]);
  assert.deepEqual(labelled.rows.at(-1), [[words('lemma')], [words('a head word')]]);
  assert.equal(await lsp.stop(), 0);
});
