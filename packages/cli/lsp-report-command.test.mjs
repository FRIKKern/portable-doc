// portable-doc lsp: workspace/executeCommand portable-doc.showReport writes report's page of the workspace folder
// to the temp folder, never into the workspace, and answers its file URI; a "Folder health" lens on an open doc runs it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask(method, params) for its reply. */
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
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const next = (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle()));
  let id = 0;
  return {
    send,
    ask(method, params) {
      const n = ++id;
      send({ id: n, method, params });
      return next((m) => m.id === n && m.method === undefined);
    },
    exited,
    kill: () => child.kill(),
  };
}

// Every file under `dir` with its size and modified time, to see nothing was written there.
const listing = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((f) => {
  const s = fs.statSync(path.join(dir, f));
  return [f, s.size, s.mtimeMs];
});
const doc = (...blocks) => `${JSON.stringify({ blocks }, null, 2)}\n`;
const LIGHTS = doc({ type: 'heading', level: 2, text: 'Lights' }, { type: 'heading', level: 4, text: 'Red and green' });
const BUOYS = doc({ type: 'heading', level: 2, text: 'Buoys' }, { type: 'paragraph', text: '' });
const CHARTS = doc({ type: 'paragraph', content: [{ type: 'text', value: 'See the lights', marks: [{ type: 'link', href: './lights.json' }] }] });

test('Show folder health writes the workspace report to the temp folder, answers its URI and leaves the workspace as it was', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-report-')));
  const lsp = client();
  try {
    fs.writeFileSync(path.join(dir, 'lights.json'), LIGHTS);
    fs.writeFileSync(path.join(dir, 'buoys.json'), BUOYS);
    fs.mkdirSync(path.join(dir, 'more'));
    fs.writeFileSync(path.join(dir, 'more', 'charts.json'), CHARTS);
    // portable-doc.json's lint choices count, as report reads them: the heading jump is ignored.
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { ignore: ['heading-jump'] } }));
    const uri = (name) => pathToFileURL(path.join(dir, name)).href;

    const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    assert.deepEqual(init.result.capabilities.executeCommandProvider, { commands: ['portable-doc.copyLink', 'portable-doc.showReport'] });
    lsp.send({ method: 'initialized', params: {} });
    const before = listing(dir);

    // The lens sits on the first line of an open doc and names the command, with the doc as its argument.
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('buoys.json'), languageId: 'json', version: 1, text: BUOYS } } });
    const lenses = (await lsp.ask('textDocument/codeLens', { textDocument: { uri: uri('buoys.json') } })).result;
    const health = lenses.filter((l) => l.command.command === 'portable-doc.showReport');
    assert.deepEqual(health, [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, command: { title: 'Folder health', command: 'portable-doc.showReport', arguments: [uri('buoys.json')] } }]);

    const shown = await lsp.ask('workspace/executeCommand', health[0].command);
    assert.equal(shown.error, undefined);
    const page = fileURLToPath(shown.result.uri);
    assert.ok(shown.result.uri.startsWith('file:'));
    assert.equal(path.relative(fs.realpathSync(os.tmpdir()), fs.realpathSync(page)).startsWith('..'), false);
    assert.equal(path.relative(dir, page).startsWith('..'), true);
    const html = fs.readFileSync(page, 'utf8');
    assert.equal(html.match(/<details class="row/g).length, 3);
    for (const name of ['lights.json', 'buoys.json', path.join('more', 'charts.json')]) assert.ok(html.includes(`<span>${name}</span>`), name);
    assert.match(html, /empty-paragraph/);
    assert.doesNotMatch(html, /heading-jump/);
    assert.deepEqual(listing(dir), before);

    // A second call, after an edit on disk, rewrites the same file.
    fs.writeFileSync(path.join(dir, 'buoys.json'), doc({ type: 'heading', level: 2, text: 'Buoys' }, { type: 'paragraph', text: 'Keep them to port.' }));
    const again = await lsp.ask('workspace/executeCommand', { command: 'portable-doc.showReport', arguments: [] });
    assert.equal(again.result.uri, shown.result.uri);
    assert.doesNotMatch(fs.readFileSync(page, 'utf8'), /empty-paragraph/);

    // Another command is not one portable-doc has.
    assert.equal((await lsp.ask('workspace/executeCommand', { command: 'portable-doc.nothing' })).error.code, -32601);

    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
    fs.rmSync(page, { force: true });
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('with no workspace folder there is no lens, and the command is refused with a reason', async () => {
  const lsp = client();
  try {
    await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
    const text = doc({ type: 'paragraph', text: 'Alone.' });
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: 'untitled:Untitled-1', languageId: 'json', version: 1, text } } });
    assert.deepEqual((await lsp.ask('textDocument/codeLens', { textDocument: { uri: 'untitled:Untitled-1' } })).result, []);
    const refused = await lsp.ask('workspace/executeCommand', { command: 'portable-doc.showReport', arguments: [] });
    assert.equal(refused.error.code, -32803);
    assert.match(refused.error.message, /workspace folder/);
  } finally {
    lsp.kill();
  }
});
