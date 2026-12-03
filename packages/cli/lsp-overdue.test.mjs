// portable-doc lsp's overdue checklist items (lsp-overdue.js), over the framed server with today fixed: an
// unchecked item due before today is an overdue Warning naming the days, one due today an Information, a checked
// or later one nothing; the quick fix Check this item clears it; "lsp": { "overdue": "off" } publishes none.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { parseConfig } from './config.js';
import { frame, framer, server } from './lsp-core.js';

const TODAY = '2026-12-03';

/** An in-process portable-doc lsp on TODAY: open(text), change(text), request(method, params) and the last overdue diagnostics. */
function client(uri) {
  const published = [];
  const replies = new Map();
  const decode = framer((m) => (m.id !== undefined && m.method === undefined ? replies.get(m.id)?.(m.result) : published.push(m)));
  const lsp = server((t) => decode(Buffer.from(t)), 'test', { today: () => TODAY });
  const send = (m) => lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', ...m })));
  let id = 0;
  return {
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } }),
    change: (text) => send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text }] } }),
    request(method, params) {
      let got;
      replies.set(++id, (r) => (got = r));
      send({ id, method, params });
      return got;
    },
    overdue: () => published.filter((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri).at(-1).params.diagnostics.filter((d) => d.code === 'overdue'),
  };
}

/** `text` with one workspace edit's change to `uri` applied. */
function apply(text, edit, uri) {
  const [{ range, newText }] = edit.changes[uri];
  const starts = [0];
  for (const m of text.matchAll(/\n/g)) starts.push(m.index + 1);
  const at = (p) => starts[p.line] + p.character;
  return text.slice(0, at(range.start)) + newText + text.slice(at(range.end));
}

const DOC = [
  '{',
  '  "blocks": [',
  '    {',
  '      "type": "list",',
  '      "task": true,',
  '      "items": [',
  '        { "text": "Send the draft due:2026-12-01" },',
  '        { "text": "Book the room due:2026-12-03" },',
  '        { "text": "Order lunch due:2026-11-20", "checked": true },',
  '        { "text": "Plan the party due:2026-12-10" },',
  '        { "text": "Water the plants" }',
  '      ]',
  '    }',
  '  ]',
  '}',
].join('\n');

const folder = (config) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-overdue-'));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return pathToFileURL(path.join(dir, 'plan.json')).href;
};

test('an unchecked item due two days ago is an overdue Warning, one due today an Information, a checked one nothing', () => {
  const lsp = client(folder());
  lsp.open(DOC);
  const found = lsp.overdue();
  assert.deepEqual(found.map((d) => [d.range.start.line, d.severity, d.message]), [
    [6, 2, 'Due 2026-12-01, 2 days ago'],
    [7, 3, 'Due today, 2026-12-03'],
  ]);
  assert.equal(found[0].source, 'portable-doc');
  assert.match(found[0].codeDescription.href, /cli\.html#tasks$/);
});

test('the quick fix Check this item checks the overdue item and clears its warning', () => {
  const uri = folder();
  const lsp = client(uri);
  lsp.open(DOC);
  const [late] = lsp.overdue();
  const actions = lsp.request('textDocument/codeAction', { textDocument: { uri }, range: late.range, context: { diagnostics: [late], only: ['quickfix'] } });
  const fix = actions.find((a) => a.kind === 'quickfix' && a.title === 'Check this item');
  assert.ok(fix, JSON.stringify(actions.map((a) => a.title)));
  assert.deepEqual(fix.diagnostics, [late]);
  const next = apply(DOC, fix.edit, uri);
  assert.equal(JSON.parse(next).blocks[0].items[0].checked, true);
  assert.deepEqual(JSON.parse(next).blocks[0].items.slice(1), JSON.parse(DOC).blocks[0].items.slice(1));
  lsp.change(next);
  assert.deepEqual(lsp.overdue().map((d) => d.message), ['Due today, 2026-12-03']);
});

test('"lsp": { "overdue": "off" } in portable-doc.json publishes no overdue diagnostic', () => {
  const lsp = client(folder({ lsp: { overdue: 'off' } }));
  lsp.open(DOC);
  assert.deepEqual(lsp.overdue(), []);
  const on = client(folder({ lsp: { overdue: 'warning' } }));
  on.open(DOC);
  assert.equal(on.overdue().length, 2);
});

test('lsp.overdue takes only "warning" or "off"', () => {
  assert.throws(() => parseConfig({ lsp: { overdue: 'loud' } }), (e) => /"lsp.overdue" must be "warning" or "off"/.test(e.message) && JSON.stringify(e.at) === '["lsp","overdue"]');
});
