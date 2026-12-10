import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child over stdio: ask(method, params) gives the response, tell(method, params) notifies, shown lists the messages it showed. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map();
  const shown = [];
  child.stdout.on('data', framer((m) => {
    if (m.method === 'window/showMessage') shown.push(m.params.message);
    if (m.id !== undefined && waiting.has(m.id)) waiting.get(m.id)(m);
  }));
  let id = 0;
  return {
    shown,
    ask(method, params) {
      const n = ++id;
      const answer = new Promise((resolve) => waiting.set(n, resolve));
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return answer;
    },
    tell: (method, params) => child.stdin.write(frame({ jsonrpc: '2.0', method, params })),
    async close() {
      const exited = new Promise((resolve) => child.on('exit', resolve));
      await this.ask('shutdown', null);
      child.stdin.write(frame({ jsonrpc: '2.0', method: 'exit' }));
      assert.equal(await exited, 0);
    },
  };
}

const text = (value) => ({ type: 'text', value });
const tag = (name) => ({ type: 'tag', name });
const para = (...content) => ({ type: 'paragraph', content });

/** The text with the edits applied, last first. */
function applied(out, edits) {
  const starts = [0, ...[...out.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return JSON.parse(out);
}

function workspace() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-rename-tag-')));
  const docs = {
    'pager.json': { title: 'Pager', meta: { tags: ['ops', 'operations', 'pager'] }, blocks: [para(text('Ask '), tag('ops/oncall'), text(' first.'))] },
    'notes/week.json': { title: 'Week', blocks: [para(text('Pager duty, see '), tag('ops'), text(' and ops.'))] },
    'notes/runbook.json': { title: 'Runbook', meta: { tags: ['ops/oncall'] }, blocks: [para(text('Paged? '), tag('ops/oncall/night'))] },
    'notes/other.json': { title: 'Other', meta: { tags: ['opsec'] }, blocks: [para(tag('opsec'))] },
  };
  for (const [name, doc] of Object.entries(docs)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
  }
  return dir;
}

test('rename on a #tag renames it in meta.tags and #tag nodes of every doc in the folder, nested tags too', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = workspace();
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  const week = read('notes/week.json');
  lsp.tell('textDocument/didOpen', { textDocument: { uri: uri('notes/week.json'), languageId: 'json', version: 1, text: week } });
  const lines = week.split('\n');
  const line = lines.findIndex((l) => l.includes('"name": "ops"'));
  const position = { line, character: lines[line].indexOf('"ops"') + 2 };
  const textDocument = { uri: uri('notes/week.json') };

  const prepared = await lsp.ask('textDocument/prepareRename', { textDocument, position });
  assert.equal(prepared.result.placeholder, 'ops');

  const { result } = await lsp.ask('textDocument/rename', { textDocument, position, newName: 'operations' });
  assert.deepEqual(Object.keys(result.changes).sort(), [uri('notes/runbook.json'), uri('notes/week.json'), uri('pager.json')]);
  const pager = applied(read('pager.json'), result.changes[uri('pager.json')]);
  assert.deepEqual(pager.meta.tags, ['operations', 'pager']);
  assert.deepEqual(pager.blocks[0].content[1], tag('operations/oncall'));
  const after = applied(week, result.changes[uri('notes/week.json')]);
  assert.deepEqual(after.blocks[0].content[1], tag('operations'));
  assert.equal(after.blocks[0].content[2].value, ' and ops.', 'an ordinary word is left as it is');
  const runbook = applied(read('notes/runbook.json'), result.changes[uri('notes/runbook.json')]);
  assert.deepEqual(runbook.meta.tags, ['operations/oncall']);
  assert.deepEqual(runbook.blocks[0].content[1], tag('operations/oncall/night'));
  assert.ok(lsp.shown.some((m) => /#operations is already a tag/.test(m)), 'a rename onto a used tag says the two merge');
  await lsp.close();
});

test('rename on a part of a nested tag in meta.tags renames that path; rename on an ordinary word is not a tag rename', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = workspace();
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const runbook = fs.readFileSync(path.join(dir, 'notes/runbook.json'), 'utf8');
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  lsp.tell('textDocument/didOpen', { textDocument: { uri: uri('notes/runbook.json'), languageId: 'json', version: 1, text: runbook } });
  const textDocument = { uri: uri('notes/runbook.json') };
  const lines = runbook.split('\n');
  const line = lines.findIndex((l) => l.trim() === '"ops/oncall"');
  const position = { line, character: lines[line].indexOf('oncall') + 1 };

  const prepared = await lsp.ask('textDocument/prepareRename', { textDocument, position });
  assert.equal(prepared.result.placeholder, 'ops/oncall');
  const { result } = await lsp.ask('textDocument/rename', { textDocument, position, newName: 'ops/pager' });
  assert.deepEqual(Object.keys(result.changes).sort(), [uri('notes/runbook.json'), uri('pager.json')]);
  const after = applied(runbook, result.changes[uri('notes/runbook.json')]);
  assert.deepEqual(after.meta.tags, ['ops/pager']);
  assert.deepEqual(after.blocks[0].content[1], tag('ops/pager/night'));
  assert.ok(!lsp.shown.some((m) => /already a tag/.test(m)), 'a new tag no doc uses merges nothing');

  const word = { line: lines.findIndex((l) => l.includes('Paged?')), character: lines.find((l) => l.includes('Paged?')).indexOf('Paged') + 1 };
  const plain = await lsp.ask('textDocument/rename', { textDocument, position: word, newName: 'operations' });
  assert.ok(plain.error, 'an ordinary word gets no rename');
  assert.match(plain.error.message, /"id" value or a #link/);
  const refused = await lsp.ask('textDocument/rename', { textDocument, position, newName: 'two words' });
  assert.match(refused.error.message, /is not a tag/);
  await lsp.close();
});
