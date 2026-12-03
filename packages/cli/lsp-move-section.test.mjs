import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validate } from '@portable-doc/validate';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child over stdio: ask(method, params) gives the response. */
function client() {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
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
    send: (method, params) => child.stdin.write(frame({ jsonrpc: '2.0', method, params })),
    async close() {
      const exited = new Promise((resolve) => child.on('exit', resolve));
      await this.ask('shutdown', null);
      this.send('exit');
      assert.equal(await exited, 0);
    },
  };
}

const text = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const heading = (level, words) => ({ type: 'heading', level, text: words });
const CAPS = { workspace: { workspaceEdit: { documentChanges: true, resourceOperations: ['create'] } } };

/** `before` with the edits applied, last first. */
function applied(before, edits) {
  let out = before;
  const starts = [0, ...[...out.matchAll(/\n/g)].map((m) => m.index + 1)];
  const at = (p) => starts[p.line] + p.character;
  for (const e of [...edits].sort((a, b) => at(b.range.start) - at(a.range.start))) out = out.slice(0, at(e.range.start)) + e.newText + out.slice(at(e.range.end));
  return JSON.parse(out);
}

test('lsp Move section to new doc: the Install section goes to install.json, a link stays in its place and every #install link follows it', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-move-section-')));
  const guide = { title: 'Guide', blocks: [heading(2, 'Intro'), para(text('See install', '#install')), heading(2, 'Install'), para(text('Run it.')), heading(3, 'Notes'), para(text('Back to intro', '#intro')), heading(2, 'Use'), para(text('Use it.'))] };
  const guideText = `${JSON.stringify(guide, null, 2)}\n`;
  const otherText = `${JSON.stringify({ blocks: [para(text('install', './guide.json#install'))] }, null, 2)}\n`;
  fs.writeFileSync(path.join(dir, 'guide.json'), guideText);
  fs.writeFileSync(path.join(dir, 'other.json'), otherText);
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: CAPS });
  assert.ok(init.result.capabilities.codeActionProvider.codeActionKinds.includes('refactor.move'));
  lsp.send('initialized', {});
  lsp.send('textDocument/didOpen', { textDocument: { uri, languageId: 'json', version: 1, text: guideText } });
  const lines = guideText.split('\n');
  const on = (words) => ({ start: { line: lines.findIndex((l) => l.includes(words)), character: 6 }, end: { line: lines.findIndex((l) => l.includes(words)), character: 6 } });
  const actions = async (range) => (await lsp.ask('textDocument/codeAction', { textDocument: { uri }, range, context: { diagnostics: [] } })).result.filter((a) => a.kind === 'refactor.move');

  assert.deepEqual(await actions(on('"Run it."')), [], 'a paragraph is no heading');
  const [move] = await actions(on('"Install"'));
  assert.equal(move.title, 'Move section to new doc');
  const changes = move.edit.documentChanges;
  const installUri = pathToFileURL(path.join(dir, 'install.json')).href;
  assert.deepEqual(changes[0], { kind: 'create', uri: installUri, options: { overwrite: false, ignoreIfExists: false } });
  const edited = (u) => changes.find((c) => c.textDocument?.uri === u).edits;
  const install = applied('', edited(installUri));
  assert.deepEqual(install, { title: 'Install', blocks: [heading(2, 'Install'), para(text('Run it.')), heading(3, 'Notes'), para(text('Back to intro', './guide.json#intro'))] });
  const left = applied(guideText, edited(uri));
  assert.deepEqual(left, { title: 'Guide', blocks: [heading(2, 'Intro'), para(text('See install', './install.json#install')), para(text('Install', './install.json')), heading(2, 'Use'), para(text('Use it.'))] });
  const other = applied(otherText, edited(pathToFileURL(path.join(dir, 'other.json')).href));
  assert.deepEqual(other.blocks[0].content[0].marks[0].href, './install.json#install');
  for (const doc of [install, left, other]) assert.equal(validate(doc).ok, true);

  // A name already taken: the next free one, as install-2.json.
  fs.writeFileSync(path.join(dir, 'install.json'), `${JSON.stringify({ blocks: [] })}\n`);
  const [again] = await actions(on('"Install"'));
  assert.equal(again.edit.documentChanges[0].uri, pathToFileURL(path.join(dir, 'install-2.json')).href);

  // A client that resolves edits gets the action bare, and its edit on codeAction/resolve (install.json being taken now).
  await lsp.close();
  const lazy = client();
  await lazy.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: { ...CAPS, textDocument: { codeAction: { resolveSupport: { properties: ['edit'] } } } } });
  lazy.send('textDocument/didOpen', { textDocument: { uri, languageId: 'json', version: 1, text: guideText } });
  const [bare] = (await lazy.ask('textDocument/codeAction', { textDocument: { uri }, range: on('"Install"'), context: { diagnostics: [], only: ['refactor'] } })).result;
  assert.equal(bare.edit, undefined);
  const resolved = (await lazy.ask('codeAction/resolve', bare)).result;
  assert.deepEqual(applied(guideText, resolved.edit.documentChanges.find((c) => c.textDocument?.uri === uri).edits), JSON.parse(JSON.stringify(left).replaceAll('./install.json', './install-2.json')));
  await lazy.close();
});
