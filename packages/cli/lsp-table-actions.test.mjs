// portable-doc lsp's table edits (lsp-table.js), over the stdio server: on a cell of a 3x3 table each
// edit keeps the head row, cell marks and cols in step, is laid out as format writes it and validates.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const URI = 'file:///tmp/portable-doc-lsp-table/stock.json';
const KIND = 'refactor.rewrite.table';

/** portable-doc lsp as a child: request(method, params) for its reply, open(text), change(text), and stop() for its exit code. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let id = 0;
  let version = 1;
  child.stdout.on('data', framer((m) => m.id !== undefined && replies.get(m.id)?.(m)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  const exited = new Promise((resolve) => child.on('exit', resolve));
  return {
    request,
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri: URI, languageId: 'json', version, text } } }),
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

const words = (value) => [{ type: 'text', value }];
const bold = (value) => [{ type: 'strong', children: [{ type: 'text', value }] }];
const TABLE = {
  type: 'table',
  id: 'stock',
  cols: [{}, { type: 'num', align: 'right' }, {}],
  head: [words('Item'), words('Count'), words('Note')],
  rows: [
    [words('Rope'), words('10'), bold('check')],
    [words('Fuel'), words('9'), words('full')],
    [words('Tent'), words('100'), words('dry')],
  ],
};
const DOC = `${JSON.stringify({ blocks: [{ type: 'heading', level: 1, content: words('Stock') }, TABLE] }, null, 2)}\n`;

/** The cursor on the first line holding `needle`, at it. */
function at(text, needle) {
  const lines = text.split('\n');
  const line = lines.findIndex((l) => l.includes(needle));
  assert.ok(line >= 0, `no line holds ${needle}`);
  const position = { line, character: lines[line].indexOf(needle) };
  return { range: { start: position, end: position } };
}

const tableActions = async (lsp, text, needle) => {
  const reply = await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, ...at(text, needle), context: { diagnostics: [] } });
  return reply.result.filter((a) => a.kind === KIND);
};
const cellText = (cell) => cell.map((n) => n.value ?? n.children.map((c) => c.value).join('')).join('');
const grid = (table) => table.rows.map((row) => row.map(cellText));
const after = (text, action) => {
  const next = apply(text, action.edit);
  const doc = JSON.parse(next);
  assert.ok(validate(doc).ok, `${action.title} gives a doc that validates`);
  return { next, table: doc.blocks[1] };
};

test('a table cell offers add row, add column, delete row and column and sort, each keeping the head, marks and cols', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  lsp.open(DOC);
  const actions = await tableActions(lsp, DOC, '"9"');
  assert.deepEqual(actions.map((a) => a.title), ['Add row below', 'Add column right', 'Delete this row', 'Delete this column', 'Sort by this column']);
  const by = Object.fromEntries(actions.map((a) => [a.title, a]));

  const added = after(DOC, by['Add row below']).table;
  assert.equal(added.rows.length, 4);
  assert.deepEqual(grid(added), [['Rope', '10', 'check'], ['Fuel', '9', 'full'], ['', '', ''], ['Tent', '100', 'dry']]);
  assert.deepEqual(added.rows[2], [[], [], []]);
  assert.deepEqual(added.rows[0][2], bold('check'), 'a cell keeps its marks');
  assert.deepEqual([added.id, added.head, added.cols], [TABLE.id, TABLE.head, TABLE.cols]);

  const widened = after(DOC, by['Add column right']).table;
  assert.deepEqual(widened.cols, [{}, { type: 'num', align: 'right' }, {}, {}], 'cols, with the align, stays in step');
  assert.deepEqual(widened.head.map(cellText), ['Item', 'Count', '', 'Note']);
  assert.deepEqual(grid(widened)[1], ['Fuel', '9', '', 'full']);

  assert.deepEqual(grid(after(DOC, by['Delete this row']).table), [['Rope', '10', 'check'], ['Tent', '100', 'dry']]);
  const narrower = after(DOC, by['Delete this column']).table;
  assert.deepEqual(narrower.cols, [{}, {}]);
  assert.deepEqual(narrower.head.map(cellText), ['Item', 'Note']);

  // Count is a num column: 9 < 10 < 100, not the text order 10 < 100 < 9; the head row stays on top.
  const sorted = after(DOC, by['Sort by this column']);
  assert.deepEqual(grid(sorted.table).map((r) => r[1]), ['9', '10', '100']);
  assert.deepEqual(sorted.table.head, TABLE.head);
  assert.equal(sorted.next, `${JSON.stringify({ blocks: [JSON.parse(DOC).blocks[0], sorted.table] }, null, 2)}\n`, 'laid out as format writes it');

  // Once it is sorted, the same cell offers the descending sort.
  lsp.change(sorted.next);
  const again = await tableActions(lsp, sorted.next, '"9"');
  const down = again.find((a) => a.title === 'Sort by this column (descending)');
  assert.ok(down, 'a sorted column offers the descending sort');
  assert.deepEqual(grid(after(sorted.next, down).table).map((r) => r[1]), ['100', '10', '9']);
  assert.equal(await lsp.stop(), 0);
});

test('the head row offers no Delete this row; a cursor outside a cell, a table with spans and only: [quickfix] get no table edits', { timeout: LSP_TIMEOUT_MS }, async () => {
  const lsp = client();
  lsp.open(DOC);
  const head = await tableActions(lsp, DOC, '"Count"');
  assert.deepEqual(head.map((a) => a.title), ['Add row below', 'Add column right', 'Delete this column', 'Sort by this column']);
  assert.deepEqual(grid(after(DOC, head[0]).table)[0], ['', '', ''], 'Add row below on the head row adds the first row');
  assert.deepEqual(await tableActions(lsp, DOC, '"Stock"'), []);
  const only = await lsp.request('textDocument/codeAction', { textDocument: { uri: URI }, ...at(DOC, '"9"'), context: { diagnostics: [], only: ['quickfix'] } });
  assert.deepEqual(only.result.filter((a) => a.kind === KIND), []);
  const spanned = `${JSON.stringify({ blocks: [{ type: 'heading', level: 1, content: words('Stock') }, { ...TABLE, spans: [{ row: 0, col: 0, colspan: 2 }] }] }, null, 2)}\n`;
  lsp.change(spanned);
  assert.deepEqual(await tableActions(lsp, spanned, '"9"'), []);
  assert.equal(await lsp.stop(), 0);
});
