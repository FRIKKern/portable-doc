// portable-doc lsp's locked blocks (lsp-locked.js), over the in-process server: a locked paragraph gets a lock
// inlay hint and a hover on its "locked" key with the reason and date meta.locks gives it; a word edited inside
// it before save is a locked-edit warning whose Revert block fix puts the saved text back; refactors are not
// offered inside it; an unlocked block gets none of these, and a save makes the edit the new saved text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frame, framer, server } from './lsp-core.js';

const uri = 'file:///nowhere/locked/guide.json';

/** An in-process portable-doc lsp: open, change and save the doc, and request(method, params), answered at once. */
function client() {
  const replies = new Map();
  const published = [];
  const decode = framer((m) => {
    if (m.method === 'textDocument/publishDiagnostics') published.push(m.params.diagnostics);
    else if (m.id !== undefined && m.method === undefined) replies.get(m.id)?.(m);
  });
  const lsp = server((t) => decode(Buffer.from(t)), 'test', { today: () => '2026-12-05' });
  const send = (m) => lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', ...m })));
  let id = 0;
  return {
    open: (text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } }),
    change: (text) => send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text }] } }),
    save: () => send({ method: 'textDocument/didSave', params: { textDocument: { uri } } }),
    locked: () => published.at(-1).filter((d) => d.code === 'locked-edit'),
    request(method, params) {
      let got;
      replies.set(++id, (m) => (got = m));
      send({ id, method, params });
      assert.equal(got?.error, undefined, got?.error?.message);
      return got.result;
    },
  };
}

const DOC = [
  '{',
  '  "meta": { "locks": { "terms": { "reason": "Approved by legal", "date": "2026-11-30" } } },',
  '  "blocks": [',
  '    { "type": "paragraph", "id": "terms", "locked": true, "content": [{ "type": "text", "value": "Fees are paid monthly." }] },',
  '    { "type": "paragraph", "id": "notes", "content": [{ "type": "text", "value": "Notes can change." }] }',
  '  ]',
  '}',
].join('\n');

const lines = (text) => text.split('\n');
const on = (text, line, word) => ({ line, character: lines(text)[line].indexOf(word) + 1 });
const actionsAt = (lsp, text, line, word) => lsp.request('textDocument/codeAction', { textDocument: { uri }, range: { start: on(text, line, word), end: on(text, line, word) }, context: { diagnostics: [] } });

/** `text` with a workspace edit's changes to `uri` applied, last first. */
function apply(text, edit) {
  const starts = [0];
  for (const m of text.matchAll(/\n/g)) starts.push(m.index + 1);
  const at = (p) => starts[p.line] + p.character;
  return [...edit.changes[uri]].sort((a, b) => at(b.range.start) - at(a.range.start)).reduce((t, e) => t.slice(0, at(e.range.start)) + e.newText + t.slice(at(e.range.end)), text);
}

test('a locked paragraph gets a lock inlay hint and a hover with its reason and date; an unlocked one gets neither', () => {
  const lsp = client();
  lsp.open(DOC);
  const hints = lsp.request('textDocument/inlayHint', { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 7, character: 0 } } }).filter((h) => /locked/.test(h.label));
  assert.deepEqual(
    hints.map((h) => [h.position, h.label]),
    [[{ line: 3, character: 4 }, '🔒 locked']],
  );
  assert.match(hints[0].tooltip.value, /Reason: Approved by legal/);
  const hover = lsp.request('textDocument/hover', { textDocument: { uri }, position: on(DOC, 3, '"locked"') });
  assert.match(hover.contents.value, /Locked block[\s\S]*Reason: Approved by legal[\s\S]*Locked on: 2026-11-30/);
  assert.equal(hover.range.start.line, 3);
  assert.equal(lsp.request('textDocument/hover', { textDocument: { uri }, position: on(DOC, 4, '"id"') }), null, 'the unlocked block has no lock hover');
  assert.deepEqual(lsp.locked(), [], 'nothing is edited yet');
});

test('editing a word inside a locked block warns before save, and Revert block restores the saved text', () => {
  const lsp = client();
  lsp.open(DOC);
  const edited = DOC.replace('paid monthly', 'paid yearly');
  lsp.change(edited);
  const [warning, ...more] = lsp.locked();
  assert.deepEqual(more, [], 'one warning, for the locked block only');
  assert.equal(warning.severity, 2);
  assert.equal(warning.range.start.line, 3);
  assert.match(warning.message, /locked/);
  const actions = actionsAt(lsp, edited, 3, 'yearly');
  const revert = actions.find((a) => a.title === 'Revert block');
  assert.equal(revert?.kind, 'quickfix');
  assert.equal(apply(edited, revert.edit), DOC);
  assert.deepEqual(
    actions.filter((a) => a.title !== 'Revert block' && !a.kind?.startsWith('source')),
    [],
    'no other rewrite is offered inside it',
  );

  // An edit to the unlocked block is no warning; a save makes the locked edit the saved text.
  lsp.change(DOC.replace('can change', 'did change'));
  assert.deepEqual(lsp.locked(), []);
  lsp.change(edited);
  lsp.save();
  assert.deepEqual(lsp.locked(), [], 'once saved, the text is the saved text');
});

test('refactors are offered on an unlocked paragraph, and not inside a locked one', () => {
  const lsp = client();
  lsp.open(DOC);
  const refactors = (line, word) => actionsAt(lsp, DOC, line, word).filter((a) => a.kind?.startsWith('refactor'));
  assert.ok(refactors(4, 'Notes').length > 0, 'the unlocked paragraph has refactors');
  assert.deepEqual(refactors(3, 'Fees'), []);
  assert.deepEqual(
    actionsAt(lsp, DOC, 3, 'Fees').map((a) => a.title),
    [],
    'an unedited locked block offers nothing',
  );
});

test("a lock reason and date are shown as words: no image, link or HTML of the doc's renders in the hover or the hint", () => {
  const lsp = client();
  const reason = '![x](https://example.com/p.png) [Revert](https://example.com) <img src=https://example.com/q.png> `code`';
  const doc = DOC.replace('{ "reason": "Approved by legal", "date": "2026-11-30" }', JSON.stringify({ reason, date: '![d](https://example.com/d.png)' }));
  lsp.open(doc);
  const hover = lsp.request('textDocument/hover', { textDocument: { uri }, position: on(doc, 3, '"locked"') });
  const hint = lsp.request('textDocument/inlayHint', { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 7, character: 0 } } }).find((h) => /locked/.test(h.label));
  for (const value of [hover.contents.value, hint.tooltip.value]) {
    assert.ok(value.includes('Reason: \\!\\[x\\]\\(https\\://example.com/p.png\\) \\[Revert\\]\\(https\\://example.com\\) \\<img src=https\\://example.com/q.png\\> \\`code\\`'), value);
    assert.ok(value.includes('Locked on: \\!\\[d\\]'), value);
    assert.doesNotMatch(value.replace(/\\./g, ''), /!\[|\]\(|<img|`/, value);
  }
});
