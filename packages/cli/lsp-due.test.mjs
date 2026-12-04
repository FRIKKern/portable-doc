// portable-doc lsp's due dates and owners (lsp-due.js), over the framed server with today fixed: hover on a checklist
// item's due: value names its weekday and the days left or overdue, completion after due: offers dates from today,
// completion after @ offers the owners the folder's other docs name, and a due: that is not a date is a bad-due Warning.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { frame, framer, server } from './lsp-core.js';
import { dueChoices } from './lsp-due.js';

const TODAY = '2026-12-04';

/** An in-process portable-doc lsp on TODAY over `root`: open(uri, text), request(method, params) and the last diagnostics of a uri. */
function client(root) {
  const published = [];
  const replies = new Map();
  const decode = framer((m) => (m.id !== undefined && m.method === undefined ? replies.get(m.id)?.(m.result) : published.push(m)));
  const lsp = server((t) => decode(Buffer.from(t)), 'test', { today: () => TODAY });
  const send = (m) => lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', ...m })));
  let id = 0;
  const request = (method, params) => {
    let got;
    replies.set(++id, (r) => (got = r));
    send({ id, method, params });
    return got;
  };
  request('initialize', { capabilities: {}, workspaceFolders: [{ uri: pathToFileURL(root).href, name: 'docs' }] });
  return {
    request,
    open: (uri, text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } }),
    diagnostics: (uri) => published.filter((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri).at(-1).params.diagnostics,
  };
}

const doc = (items) => `${JSON.stringify({ blocks: [{ type: 'list', task: true, items }] }, null, 2)}\n`;
/** The position just after the first `needle` in `text`, or `back` characters before that. */
const after = (text, needle, back = 0) => {
  const at = text.indexOf(needle) + needle.length - back;
  const lines = text.slice(0, at).split('\n');
  return { line: lines.length - 1, character: lines.at(-1).length };
};

function folder() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-lsp-due-'));
  fs.writeFileSync(path.join(root, 'plan.json'), doc([{ text: '@ana send the draft due:2026-12-01' }, { text: 'book the room @bo' }, { text: '@ana water the plants' }]));
  return root;
}

test('hover on due: names the weekday, days left or overdue, and checked or open', () => {
  const root = folder();
  const lsp = client(root);
  const uri = pathToFileURL(path.join(root, 'now.json')).href;
  const text = doc([{ text: 'plan the party due:2026-12-10' }, { text: 'send the draft due:2026-12-01' }, { text: 'order lunch due:2026-12-01', checked: true }, { text: 'water due:today' }]);
  lsp.open(uri, text);
  const hover = (needle) => lsp.request('textDocument/hover', { textDocument: { uri }, position: after(text, needle, 3) })?.contents.value;
  assert.equal(hover('party due:2026-12-10'), '**due 2026-12-10**: Thursday, 6 days left · open');
  assert.equal(hover('draft due:2026-12-01'), '**due 2026-12-01**: Tuesday, 3 days overdue · open');
  assert.equal(hover('lunch due:2026-12-01'), '**due 2026-12-01**: Tuesday, 3 days ago · checked');
  assert.equal(hover('water due:today'), '**due 2026-12-04**: Friday, due today · open');
  assert.equal(hover('"plan the'), undefined);
});

test('completing due: offers today, tomorrow, next Monday and the ends of the week and month', () => {
  const root = folder();
  const lsp = client(root);
  const uri = pathToFileURL(path.join(root, 'now.json')).href;
  const text = doc([{ text: 'plan the party due:' }]);
  lsp.open(uri, text);
  const got = lsp.request('textDocument/completion', { textDocument: { uri }, position: after(text, 'party due:') });
  assert.deepEqual(got.items.map((i) => [i.label, i.detail]), [
    ['2026-12-04', 'today, Friday'],
    ['2026-12-05', 'tomorrow, Saturday'],
    ['2026-12-07', 'next Monday, Monday'],
    ['2026-12-06', 'end of this week, Sunday'],
    ['2026-12-31', 'end of this month, Thursday'],
  ]);
  assert.deepEqual(got.items[0].textEdit.range.start, after(text, 'party due:'));
  // On a Sunday the week ends today, so that day is offered once; on a Monday next Monday is a week on.
  assert.deepEqual(dueChoices('2026-12-06').map((c) => c.day), ['2026-12-06', '2026-12-07', '2026-12-31']);
  assert.equal(dueChoices('2026-12-07').find((c) => c.label === 'next Monday').day, '2026-12-14');
});

test('completing @ offers the owners the folder uses, most used first', () => {
  const root = folder();
  const lsp = client(root);
  const uri = pathToFileURL(path.join(root, 'now.json')).href;
  const text = doc([{ text: '@' }, { text: 'call the vendor' }]);
  lsp.open(uri, text);
  const got = lsp.request('textDocument/completion', { textDocument: { uri }, position: after(text, '"@') });
  assert.deepEqual(got.items.map((i) => [i.label, i.detail]), [['@ana', '2 items'], ['@bo', '1 item']]);
  assert.equal(got.items[0].textEdit.newText, '@ana');
  assert.deepEqual(got.items[0].textEdit.range.start, after(text, '"@', 1));
});

test('a due: that is not a date gets a bad-due Warning; a good one none', () => {
  const root = folder();
  const lsp = client(root);
  const uri = pathToFileURL(path.join(root, 'now.json')).href;
  lsp.open(uri, doc([{ text: 'plan the party due:2026-13-40' }, { text: 'send the draft due:2026-12-10' }, { text: 'water due:tomorrow' }]));
  const bad = lsp.diagnostics(uri).filter((d) => d.code === 'bad-due');
  assert.deepEqual(bad.map((d) => [d.severity, d.range.start.line, d.message]), [[2, 6, 'due:2026-13-40 is not a date; write due:YYYY-MM-DD, due:today or due:tomorrow']]);
  assert.match(bad[0].codeDescription.href, /cli\.html#tasks$/);
});
