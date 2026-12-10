// portable-doc lsp's quick fixes come from the rule table: every rule LINT_FIXABLE marks gets "Fix: <rule>"
// on each of its diagnostics, its edit lint --fix's own fix, and a rule not marked gets none.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { LINT_EXAMPLES, LINT_FIXABLE, LINT_RULES } from './check-sarif.js';
import { RULES } from './lint-core.js';
import { frame, framer } from './lsp-core.js';
import { jsonText } from './shared.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask, the next message that matches, and its exit. */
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
  const next = (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle()));
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return next((m) => m.id === n);
    },
    next,
    exited,
  };
}

/** `text` with one workspace edit's changes to `uri` applied, last first. */
function apply(text, edit, uri) {
  const starts = [0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  for (const { range, newText } of [...edit.changes[uri]].sort((a, b) => at(b.range.start) - at(a.range.start))) text = text.slice(0, at(range.start)) + newText + text.slice(at(range.end));
  return text;
}

const codes = (list) => list.map((d) => d.code).sort();

test('the rule table marks fixable exactly the rules whose fix says lint --fix does it', { timeout: LSP_TIMEOUT_MS }, () => {
  assert.ok(LINT_FIXABLE.size > 0);
  for (const rule of RULES) assert.equal(LINT_FIXABLE.has(rule), LINT_RULES[rule][1].includes('lint --fix'), rule);
});

test('lsp offers Fix: <rule> on the diagnostic of every fixable rule, and applying it clears that diagnostic without adding another; other rules get none', { timeout: LSP_TIMEOUT_MS }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-fix-rules-'));
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  lsp.send({ method: 'initialized', params: {} });
  // Each rule's example from the rule table, in a folder of its own with the portable-doc.json it needs.
  const plain = RULES.filter((r) => !LINT_FIXABLE.has(r) && !LINT_EXAMPLES[r].options && !LINT_EXAMPLES[r].config);
  assert.ok(plain.length > 0);
  for (const rule of [...LINT_FIXABLE, ...plain]) {
    const dir = path.join(base, rule);
    fs.mkdirSync(dir);
    const { fails, config, title } = LINT_EXAMPLES[rule];
    if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), jsonText(config));
    const uri = pathToFileURL(path.join(dir, 'notes.json')).href;
    // A rule about the doc's title (heading-repeats-title) has its example's title on the doc.
    const text = jsonText(title === undefined ? { blocks: fails } : { title, blocks: fails });
    const published = () => lsp.next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
    const opened = published();
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
    const before = (await opened).params.diagnostics;
    const diagnostic = before.find((d) => d.code === rule);
    assert.ok(diagnostic, `${rule}: no diagnostic in ${codes(before)}`);
    const actions = (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range: diagnostic.range, context: { diagnostics: [diagnostic], only: ['quickfix'] } })).result;
    const fixes = actions.filter((a) => a.title.startsWith('Fix: '));
    if (!LINT_FIXABLE.has(rule)) {
      assert.deepEqual(fixes, [], `${rule}: not fixable, so no Fix action`);
      continue;
    }
    assert.deepEqual(fixes.map((a) => [a.title, a.kind]), [[`Fix: ${rule}`, 'quickfix']], rule);
    assert.ok(fixes[0].diagnostics.some((d) => d.code === rule), `${rule}: the action names its diagnostic`);
    const fixed = apply(text, fixes[0].edit, uri);
    assert.doesNotThrow(() => JSON.parse(fixed), rule);
    const changed = published();
    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: fixed }] } });
    const after = (await changed).params.diagnostics;
    const expected = codes(before);
    expected.splice(expected.indexOf(rule), 1);
    assert.deepEqual(codes(after), expected, `${rule}: the fix clears its diagnostic and adds none`);
  }
  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
