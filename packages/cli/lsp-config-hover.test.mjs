import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { LINT_RULES } from './check-sarif.js';
import { configSchema } from './config-schema.js';
import { MAX_WORDS, RULES } from './lint-core.js';
import { frame, framer } from './lsp-core.js';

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
    child,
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

const text = [
  '{',
  '  "extends": "strict",',
  '  "lint": {',
  '    "maxWords": 200,',
  '    "headingCase": "sentence",',
  '    "severity": {',
  '      "heading-jump": "warning",',
  '      "image-alt": "error"',
  '    }',
  '  }',
  '}',
  '',
].join('\n');

test('lsp hovers a portable-doc.json key with its meaning, default and effective value, completes keys and rule names, and hints at a value the profile already sets', { timeout: LSP_TIMEOUT_MS }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-config-'));
  const file = path.join(dir, 'portable-doc.json');
  fs.writeFileSync(file, text);
  const uri = pathToFileURL(file).href;
  const lsp = client();
  t.after(() => lsp.child.kill());
  await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  lsp.send({ method: 'initialized', params: {} });
  const published = lsp.next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });

  // headingCase and image-alt are what strict sets; heading-jump differs from strict's "error", maxWords is not strict's.
  const list = (await published).params.diagnostics;
  assert.deepEqual(list.map((d) => [d.range.start.line, d.range.start.character, d.severity, d.message]), [
    [4, 4, 4, 'same as profile strict; this file need not set it'],
    [7, 6, 4, 'same as profile strict; this file need not set it'],
  ]);

  const hoverAt = async (line, character) => (await lsp.ask('textDocument/hover', { textDocument: { uri }, position: { line, character } })).result;
  const words = await hoverAt(3, 6);
  const value = words.contents.value;
  assert.ok(value.includes('`lint.maxWords`'), value);
  assert.ok(value.includes(configSchema().properties.lint.properties.maxWords.description), value);
  assert.ok(value.includes(`Default: \`${MAX_WORDS}\``), value);
  assert.ok(value.includes('In effect: `200`, from this file'), value);
  assert.ok(value.includes(`Overrides the default: \`${MAX_WORDS}\``), value);
  assert.deepEqual(words.range, { start: { line: 3, character: 4 }, end: { line: 3, character: 14 } });

  const jump = (await hoverAt(6, 9)).contents.value;
  assert.ok(jump.includes(LINT_RULES['heading-jump'][0]), jump);
  assert.ok(jump.includes('Default: `"warning"`'), jump);
  assert.ok(jump.includes('Overrides profile strict: `"error"`'), jump);
  assert.equal(await hoverAt(3, 15), null, 'a value is not a key');

  const completeAt = async (line, character) => (await lsp.ask('textDocument/completion', { textDocument: { uri }, position: { line, character } })).result;
  const severity = await completeAt(5, 17);
  assert.deepEqual(severity.map((c) => c.label), RULES);
  assert.equal(severity.find((c) => c.label === 'bare-url').detail, LINT_RULES['bare-url'][0]);
  assert.equal(severity[0].insertText, '"heading-jump"');
  const lint = await completeAt(2, 11);
  assert.ok(['ignore', 'maxWords', 'severity', 'headingCase'].every((key) => lint.some((c) => c.label === key)), JSON.stringify(lint.map((c) => c.label)));
  assert.equal(lint.find((c) => c.label === 'maxWords').detail, configSchema().properties.lint.properties.maxWords.description);
  const top = await completeAt(1, 0);
  assert.ok(['lint', 'budget', 'extends'].every((key) => top.some((c) => c.label === key)), JSON.stringify(top.map((c) => c.label)));
  // Inside a key's quotes the label replaces what is typed since the quote.
  assert.deepEqual((await completeAt(6, 10)).find((c) => c.label === 'heading-jump').textEdit, { range: { start: { line: 6, character: 7 }, end: { line: 6, character: 10 } }, newText: 'heading-jump' });

  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
