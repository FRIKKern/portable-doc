import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { LINT_RULES } from './check-sarif.js';
import { codeDetail, codeText } from './commands/codes.js';
import { explainText } from './lint-explain.js';
import { DOCS_SITE } from './lsp-explain.js';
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
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Moorings" },',
  '    { "type": "heading", "level": 4, "text": "Fees" },',
  '    { "text": "A block with no type" },',
  '    { "type": "paragraph", "content": [{ "type": "text", "value": "harbour fees", "marks": [{ "type": "link", "href": "#nowhere" }] }] }',
  '  ]',
  '}',
].join('\n');

test('lsp hover inside a diagnostic shows its code\'s or rule\'s explanation and fix, and each diagnostic links to its docs page', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-explain-'));
  const uri = pathToFileURL(path.join(dir, 'notes.json')).href;
  const lsp = client();
  try {
    await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.send({ method: 'initialized', params: {} });
    const published = lsp.next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
    const list = (await published).params.diagnostics;
    assert.deepEqual(list.map((d) => [d.code, d.codeDescription?.href]), [
      ['missing_required_field', `${DOCS_SITE}codes.html#missing_required_field`],
      ['heading-jump', `${DOCS_SITE}lint-rules.html#heading-jump`],
      ['dead-link', `${DOCS_SITE}cli.html#links`],
    ]);

    const hoverAt = async (line, character) => (await lsp.ask('textDocument/hover', { textDocument: { uri }, position: { line, character } })).result;

    const missing = await hoverAt(4, 8);
    assert.equal(missing.contents.kind, 'markdown');
    assert.ok(missing.contents.value.includes(codeText(codeDetail('missing_required_field'))), missing.contents.value);
    assert.match(missing.contents.value, /Fix: +Add the field the error names/);
    assert.deepEqual(missing.range, list[0].range);

    const jump = await hoverAt(3, 10);
    assert.ok(jump.contents.value.includes(explainText('heading-jump', false)), jump.contents.value);
    assert.ok(jump.contents.value.includes(`Fix: ${LINT_RULES['heading-jump'][1]}`));
    assert.ok(jump.contents.value.includes(`(${DOCS_SITE}lint-rules.html#heading-jump)`));
    // On the "type" value the type's fields come first, then the rule.
    const both = await hoverAt(3, 18);
    assert.match(both.contents.value, /^```text\nheading: /);
    assert.ok(both.contents.value.indexOf('heading-jump: ') > both.contents.value.indexOf('heading: '));

    const dead = await hoverAt(5, list[2].range.start.character + 2);
    assert.match(dead.contents.value, /dead-link: .*\nFix: .*links --check/);

    assert.equal(await hoverAt(2, 10), null, 'no diagnostic and no type value, no hover');
  } finally {
    lsp.send({ method: 'exit' });
    await lsp.exited;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
