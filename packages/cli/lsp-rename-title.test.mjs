import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child over stdio: ask(method, params) gives the response, tell(method, params) notifies. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => m.id !== undefined && waiting.has(m.id) && waiting.get(m.id)(m)));
  let id = 0;
  return {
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
const para = (...content) => ({ type: 'paragraph', content });
const wiki = (target, alias) => ({ type: 'wikilink', target, ...(alias ? { alias } : {}), children: [text(alias ?? target)] });

/** The text with the edits applied, last first. */
function applied(out, edits) {
  const starts = [0, ...[...out.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return JSON.parse(out);
}

function workspace() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-rename-title-')));
  const docs = {
    'release.json': { title: 'Release checklist', blocks: [{ type: 'heading', level: 1, text: 'Release checklist' }, { type: 'heading', level: 2, text: 'Tag' }] },
    'notes/plan.json': { title: 'Plan', blocks: [para(text('See '), wiki('Release checklist')), para(wiki('release checklist#Tag', 'tagging'))] },
    'notes/week.json': { title: 'This week', blocks: [para(wiki('Release checklist|this week')), para(wiki('release')), para(wiki('Plan'))] },
  };
  for (const [name, doc] of Object.entries(docs)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), `${JSON.stringify(doc, null, 2)}\n`);
  }
  return dir;
}

test('rename on the title value renames the title, its h1 and every [[Title]] wikilink to the doc', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = workspace();
  const uri = (name) => pathToFileURL(path.join(dir, name)).href;
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
  const lsp = client();
  await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
  const own = read('release.json');
  lsp.tell('textDocument/didOpen', { textDocument: { uri: uri('release.json'), languageId: 'json', version: 1, text: own } });
  const line = own.split('\n').findIndex((l) => l.includes('"title"'));
  const position = { line, character: own.split('\n')[line].indexOf('Release') + 2 };
  const textDocument = { uri: uri('release.json') };

  const prepared = await lsp.ask('textDocument/prepareRename', { textDocument, position });
  assert.equal(prepared.result.placeholder, 'Release checklist');
  assert.equal(prepared.result.range.start.line, line);

  const { result } = await lsp.ask('textDocument/rename', { textDocument, position, newName: 'Launch checklist' });
  assert.deepEqual(Object.keys(result.changes).sort(), [uri('notes/plan.json'), uri('notes/week.json'), uri('release.json')]);
  const release = applied(own, result.changes[uri('release.json')]);
  assert.equal(release.title, 'Launch checklist');
  assert.equal(release.blocks[0].text, 'Launch checklist');
  assert.equal(release.blocks[1].text, 'Tag');
  const plan = applied(read('notes/plan.json'), result.changes[uri('notes/plan.json')]);
  assert.equal(plan.blocks[0].content[1].target, 'Launch checklist');
  assert.equal(plan.blocks[1].content[0].target, 'Launch checklist#Tag');
  assert.equal(plan.blocks[1].content[0].alias, 'tagging');
  const week = applied(read('notes/week.json'), result.changes[uri('notes/week.json')]);
  assert.equal(week.blocks[0].content[0].target, 'Launch checklist|this week');
  // A link by file name still names the doc, and a link to another doc is left.
  assert.equal(week.blocks[1].content[0].target, 'release');
  assert.equal(week.blocks[2].content[0].target, 'Plan');

  // A title another doc has, or another doc's file name, is refused with a message.
  for (const [newName, word] of [['Plan', 'title'], ['week', 'file name']]) {
    const refused = await lsp.ask('textDocument/rename', { textDocument, position, newName });
    assert.equal(refused.result, undefined);
    assert.match(refused.error.message, new RegExp(`already has the ${word}`));
  }

  // Off the title value, rename is still a block id rename.
  const off = await lsp.ask('textDocument/prepareRename', { textDocument, position: { line: 0, character: 0 } });
  assert.ok(off.error);
  await lsp.close();
});
