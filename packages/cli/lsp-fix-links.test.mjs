import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { lineStarts } from './lsp-text.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, and ask(method, params) for the reply. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const seen = [];
  const waiting = [];
  const settle = () => {
    for (const w of [...waiting]) {
      const at = seen.findIndex(w.match);
      if (at !== -1) waiting.splice(waiting.indexOf(w), 1), w.resolve(seen.splice(at, 1)[0]);
    }
  };
  child.stdout.on('data', framer((m) => (seen.push(m), settle())));
  const exited = new Promise((resolve) => child.on('exit', resolve));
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

/** `text` with LSP text edits applied, last first. */
function applied(text, edits) {
  const starts = lineStarts(text);
  const at = (p) => starts[p.line] + p.character;
  let out = text;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return out;
}

const heading = (text) => `    { "type": "heading", "level": 2, "text": "${text}" },`;
const para = (href) => `    { "type": "paragraph", "content": [{ "type": "text", "value": "go", "marks": [{ "type": "link", "href": "${href}" }] }] }`;
const rows = ['{', '  "blocks": [', heading('Install'), heading('Cats'), heading('Cars'), `${para('#instal')},`, `${para('./setp.json')},`, para('#carts'), '  ]', '}'];

test('lsp offers a quick fix per dead link with one clear match, and Fix all dead links, as links --check --fix picks them', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-fix-links-'));
  fs.writeFileSync(path.join(dir, 'setup.json'), '{ "blocks": [{ "type": "paragraph", "text": "Setup" }] }\n');
  const file = path.join(dir, 'guide.json');
  const text = `${rows.join('\n')}\n`;
  fs.writeFileSync(file, text);
  const uri = pathToFileURL(file).href;
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  assert.ok(init.result.capabilities.codeActionProvider.codeActionKinds.includes('source.fixDeadLinks'));
  lsp.send({ method: 'initialized', params: {} });
  const published = lsp.next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
  const dead = (await published).params.diagnostics.filter((d) => d.code === 'dead-link');
  assert.deepEqual(
    dead.map((d) => d.range.start.line),
    [5, 6, 7],
  );
  const range = { start: { line: 0, character: 0 }, end: { line: rows.length, character: 0 } };

  const quick = (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range, context: { diagnostics: dead, only: ['quickfix'] } })).result.filter((a) => a.title.startsWith('Change to'));
  assert.deepEqual(
    quick.map((a) => [a.title, a.kind, a.diagnostics.map((d) => d.range.start.line)]),
    [
      ['Change to #install', 'quickfix', [5]],
      ['Change to ./setup.json', 'quickfix', [6]],
    ],
  );
  const one = applied(text, quick[0].edit.changes[uri]).split('\n');
  assert.equal(one[5], para('#install') + ',', 'only the address changes; the rest of the block stays as it is');
  assert.deepEqual(one.filter((l, i) => i !== 5), rows.concat('').filter((l, i) => i !== 5));
  assert.equal(applied(text, quick[1].edit.changes[uri]).split('\n')[6], para('./setup.json') + ',');

  // One line asked for: only that line's fix.
  const line6 = (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range: { start: { line: 6, character: 0 }, end: { line: 6, character: 0 } }, context: { diagnostics: [], only: ['quickfix'] } })).result.filter((a) => a.title.startsWith('Change to'));
  assert.deepEqual(
    line6.map((a) => a.title),
    ['Change to ./setup.json'],
  );

  const all = (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range, context: { diagnostics: [], only: ['source.fixDeadLinks'] } })).result;
  assert.deepEqual(
    all.map((a) => [a.title, a.kind]),
    [['Fix all dead links', 'source.fixDeadLinks']],
  );
  const fixed = applied(text, all[0].edit.changes[uri]).split('\n');
  assert.deepEqual(fixed.slice(5, 8), [`${para('#install')},`, `${para('./setup.json')},`, para('#carts')], '#carts is as near #cats as #cars, so it is left');

  // Fix-all on save asks for source.fixAll: the dead-link action is not one, so the two never clash.
  const onSave = (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range, context: { diagnostics: [], only: ['source.fixAll'] } })).result;
  assert.ok(!onSave.some((a) => a.kind === 'source.fixDeadLinks'));

  // The same fixes links --check --fix would write.
  const cli = spawnSync(process.execPath, [BIN, 'links', '--check', '--fix', '--dry-run', '--json', file], { encoding: 'utf8' });
  assert.deepEqual(
    JSON.parse(cli.stdout).fixed.map((f) => [f.from, f.to]),
    [
      ['#instal', '#install'],
      ['./setp.json', './setup.json'],
    ],
  );

  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});

test('lsp offers no dead-link fix for a doc not on disk with a relative link, nor for a link with no near match', async () => {
  const uri = 'untitled:Untitled-1';
  const text = `${['{', '  "blocks": [', heading('Install'), `${para('#instal')},`, `${para('./setp.json')},`, para('#zzz'), '  ]', '}'].join('\n')}\n`;
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
  const range = { start: { line: 0, character: 0 }, end: { line: 8, character: 0 } };
  const actions = (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range, context: { diagnostics: [] } })).result;
  assert.deepEqual(
    actions.filter((a) => a.title.startsWith('Change to') || a.kind === 'source.fixDeadLinks').map((a) => [a.title, a.edit.changes[uri].length]),
    [
      ['Change to #install', 1],
      ['Fix all dead links', 1],
    ],
  );
  await lsp.ask('shutdown', null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
});
