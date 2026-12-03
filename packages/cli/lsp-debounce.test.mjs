import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { RUN } from './commands/check.js';
import { parseConfig } from './config.js';
import { frame, framer, server } from './lsp-core.js';

// A typed doc's diagnostics wait for typing to pause (lsp.debounceMs, 300 by default) and stop at
// lsp.maxProblems a doc (500 by default), after one Information giving the total. The clock is node:test's fake one.

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

/** A doc's uri in a fresh folder, with `config` as its portable-doc.json when given. */
function docIn(config) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-debounce-')));
  made.push(dir);
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return pathToFileURL(path.join(dir, 'notes.json')).href;
}

/** An in-process portable-doc lsp as the lsp command runs it, on one doc: open, change, close, request (its reply, if one came) and the lists it published. */
function client(uri) {
  const published = [];
  const replies = new Map();
  const decode = framer((m) => {
    if (m.id !== undefined && m.method === undefined) replies.set(m.id, m);
    else if (m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri) published.push(m.params.diagnostics);
  });
  const lsp = server((t) => decode(Buffer.from(t)), 'test', { debounce: true });
  const send = (m) => lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', ...m })));
  let id = 0;
  return {
    published,
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } }),
    change: (text, version) => send({ method: 'textDocument/didChange', params: { textDocument: { uri, version }, contentChanges: [{ text }] } }),
    close: () => send({ method: 'textDocument/didClose', params: { textDocument: { uri } } }),
    hover: (position) => (send({ id: ++id, method: 'textDocument/hover', params: { textDocument: { uri }, position } }), replies.get(id)),
  };
}

const doc = (blocks) => `{\n  "blocks": [\n${blocks.map((b) => `    ${JSON.stringify(b)}`).join(',\n')}\n  ]\n}\n`;
const HEADING = { type: 'heading', level: 1, text: 'Field notes' };
// Each empty paragraph is one empty-paragraph Warning; the first is on line 3.
const empties = (n, more = []) => doc([HEADING, ...Array.from({ length: n }, () => ({ type: 'paragraph', text: '' })), ...more]);

test('ten changes within 100 ms lead to one diagnostics run, 300 ms after the last', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lint = t.mock.method(RUN, 'lint');
  const lsp = client(docIn());
  lsp.open(empties(1));
  assert.equal(lsp.published.length, 1, 'an opened doc is checked at once');
  for (let i = 0; i < 10; i++) {
    lsp.change(empties(i + 2), i + 2);
    t.mock.timers.tick(10);
  }
  assert.equal(lsp.published.length, 1, 'nothing while typing');
  t.mock.timers.tick(289);
  assert.equal(lsp.published.length, 1, 'nothing 299 ms after the last change');
  t.mock.timers.tick(1);
  assert.equal(lsp.published.length, 2, 'one run 300 ms after it');
  assert.equal(lint.mock.callCount(), 2, 'lint ran once on open and once after typing');
  assert.equal(lsp.published[1].length, 11, 'on the last text: eleven empty paragraphs');
  t.mock.timers.tick(1000);
  assert.equal(lsp.published.length, 2, 'and no other run');
});

test('a hover during a pending run answers at once, from the new text and the last diagnostics', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lsp = client(docIn());
  lsp.open(empties(1));
  const line = empties(1).split('\n')[3];
  const position = { line: 3, character: line.indexOf('"paragraph"') + 2 };
  lsp.change(empties(1).replace('"text":""', '"text":"Boats leave at noon."'), 2);
  const pending = lsp.hover(position);
  assert.ok(pending, 'answered before the run');
  assert.equal(lsp.published.length, 1, 'the run still waits');
  assert.match(pending.result.contents.value, /paragraph/, "the type's fields, from the new text");
  assert.match(pending.result.contents.value, /empty-paragraph/, 'the diagnostic last shown there');
  t.mock.timers.tick(300);
  assert.deepEqual(lsp.published[1], [], 'the run clears it');
  assert.doesNotMatch(lsp.hover(position).result.contents.value, /empty-paragraph/);
  lsp.change(empties(2), 3);
  lsp.close();
  t.mock.timers.tick(300);
  assert.deepEqual(lsp.published.slice(2), [[]], 'a closed doc is cleared and not checked again');
});

test('a doc with 800 problems publishes 500 after one Information giving the total', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lsp = client(docIn());
  lsp.open(empties(800));
  const [summary, ...rest] = lsp.published[0];
  assert.equal(summary.severity, 3);
  assert.equal(summary.code, 'max-problems');
  assert.deepEqual(summary.range, { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } });
  assert.match(summary.message, /^800 problems; the 500 most severe are shown/);
  assert.ok(summary.codeDescription?.href);
  assert.equal(rest.length, 500);
  assert.ok(rest.every((d) => d.code === 'empty-paragraph'));
});

test('lsp.maxProblems 50 publishes 50, the most severe kept; lsp.debounceMs 0 checks each change at once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lsp = client(docIn({ lsp: { maxProblems: 50, debounceMs: 0 } }));
  lsp.open(empties(800));
  assert.equal(lsp.published[0].length, 51);
  assert.match(lsp.published[0][0].message, /^800 problems; the 50 most severe are shown/);
  // A block with no type, last in the doc, is an Error: it is kept over the Warnings before it.
  lsp.change(empties(800, [{ text: 'No type' }]), 2);
  assert.equal(lsp.published.length, 2, 'checked at once');
  const [summary, ...rest] = lsp.published[1];
  assert.match(summary.message, /^801 problems/);
  assert.equal(rest.length, 50);
  assert.equal(rest.filter((d) => d.severity === 1).length, 1);
  lsp.change(empties(50), 3);
  assert.equal(lsp.published[2].length, 50, 'at the cap: no summary');
  assert.ok(lsp.published[2].every((d) => d.code === 'empty-paragraph'));
});

test('lsp.debounceMs and lsp.maxProblems are read strictly', () => {
  assert.deepEqual(parseConfig({ lsp: { debounceMs: 0, maxProblems: 1 } }).lsp, { debounceMs: 0, maxProblems: 1 });
  for (const debounceMs of [-1, 1.5, '300', 10001]) assert.throws(() => parseConfig({ lsp: { debounceMs } }), (e) => /"lsp.debounceMs" must be a whole number of milliseconds from 0 to 10000/.test(e.message) && JSON.stringify(e.at) === '["lsp","debounceMs"]', String(debounceMs));
  for (const maxProblems of [0, 2.5, '500', null]) assert.throws(() => parseConfig({ lsp: { maxProblems } }), (e) => /"lsp.maxProblems" must be a whole number of 1 or more/.test(e.message) && JSON.stringify(e.at) === '["lsp","maxProblems"]', String(maxProblems));
  assert.throws(() => parseConfig({ lsp: { maxProblem: 5 } }), (e) => e.near === 'maxProblems');
});
