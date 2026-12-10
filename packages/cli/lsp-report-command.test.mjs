// portable-doc lsp: the command portable-doc.showReport writes report's page for the workspace folder to a file under the
// OS temp folder and returns its file: address; nothing is written into the workspace, and a "Folder health" lens names it.
// portable-doc.json's baseline holds problems back as report's does, its paths from that file's folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: request(method, params) for its reply, notify(method, params), and stop() for its exit code. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  child.stdout.on('data', framer((m) => m.method === undefined && replies.get(m.id)?.(m)));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  let id = 0;
  const request = (method, params) => new Promise((resolve) => (replies.set(++id, resolve), send({ id, method, params })));
  return { request, notify: (method, params) => send({ method, params }), stop: async () => (await request('shutdown'), send({ method: 'exit' }), exited), kill: () => child.kill() };
}

const doc = (title, ...blocks) => `${JSON.stringify({ title, blocks }, null, 2)}\n`;
const heading = (content) => ({ type: 'heading', level: 2, content });
const para = (content) => ({ type: 'paragraph', content });

// Every file under `dir` with its bytes and time, to show nothing was written there.
const listing = (dir) =>
  fs
    .readdirSync(dir, { recursive: true })
    .sort()
    .map((name) => {
      const stat = fs.statSync(path.join(dir, name));
      return `${name} ${stat.size} ${stat.mtimeMs}`;
    });
const rows = (html) => html.split('<details class="row').length - 1;

test('lsp: Show folder health writes report\'s page for the workspace to a temp file, returns its address, writes nothing into the workspace and rewrites the same file', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-report-')));
  const lsp = client();
  let page = null;
  try {
    fs.mkdirSync(path.join(dir, 'drafts'));
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "exclude": ["drafts/**"] }\n');
    fs.writeFileSync(path.join(dir, 'guide.json'), doc('Guide', heading('Install'), para('Run it.')));
    fs.writeFileSync(path.join(dir, 'tools.json'), doc('Tools', para('Fetch them.')));
    fs.writeFileSync(path.join(dir, 'notes.json'), doc('Notes', para('Open at noon.')));
    fs.writeFileSync(path.join(dir, 'drafts', 'later.json'), doc('Later', para('Not yet.')));
    const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
    const before = listing(dir);

    const init = await lsp.request('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    assert.ok(init.result.capabilities.executeCommandProvider.commands.includes('portable-doc.showReport'));
    lsp.notify('initialized', {});
    lsp.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'json', version: 1, text: fs.readFileSync(path.join(dir, 'guide.json'), 'utf8') } });

    // The lens sits at the top of the open doc and names the command, with the doc as its argument.
    const lenses = (await lsp.request('textDocument/codeLens', { textDocument: { uri } })).result;
    const lens = lenses.find((l) => l.command.title === 'Folder health');
    assert.ok(lens, JSON.stringify(lenses));
    assert.deepEqual(lens.range.start, { line: 0, character: 0 });
    assert.equal(lens.command.command, 'portable-doc.showReport');
    assert.deepEqual(lens.command.arguments, [uri]);

    // Running it writes the page under the temp folder: three docs, drafts/ left out as portable-doc.json asks.
    const first = await lsp.request('workspace/executeCommand', { command: lens.command.command, arguments: lens.command.arguments });
    assert.equal(first.error, undefined, JSON.stringify(first.error));
    assert.match(first.result.uri, /^file:/);
    page = fileURLToPath(first.result.uri);
    const rel = path.relative(os.tmpdir(), page);
    assert.ok(rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel), `${page} is not under ${os.tmpdir()}`);
    assert.ok(path.relative(dir, page).startsWith('..'), `${page} is inside the workspace`);
    const html = fs.readFileSync(page, 'utf8');
    assert.equal(rows(html), 3);
    for (const name of ['guide.json', 'tools.json', 'notes.json']) assert.ok(html.includes(name), name);
    assert.ok(!html.includes('later.json'));
    assert.deepEqual(listing(dir), before);

    // A second run rewrites the same file, with the doc added since.
    fs.writeFileSync(path.join(dir, 'more.json'), doc('More', para('One more.')));
    const added = listing(dir);
    const second = await lsp.request('workspace/executeCommand', { command: 'portable-doc.showReport', arguments: [uri] });
    assert.equal(second.result.uri, first.result.uri);
    assert.equal(rows(fs.readFileSync(page, 'utf8')), 4);
    assert.deepEqual(listing(dir), added);

    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
    if (page && path.basename(path.dirname(page)).startsWith('portable-doc-health-')) fs.rmSync(path.dirname(page), { recursive: true, force: true });
  }
});

test('lsp: Show folder health holds back portable-doc.json\'s baseline as report does, with doc paths from its folder', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-report-baseline-')));
  // The server starts in another folder than the workspace, as an editor starts it.
  const lsp = client();
  let page = null;
  try {
    // One lint problem a doc (an image with no alt text); check, run in the folder, writes a baseline holding a's only.
    const noAlt = (n) => doc(`Doc ${n}`, { type: 'image', src: `https://example.com/${n}.png` });
    fs.writeFileSync(path.join(dir, 'a.json'), noAlt('a'));
    spawnSync(process.execPath, [BIN, 'check', '.', '--write-baseline', 'check-baseline.json'], { cwd: dir });
    assert.ok(fs.existsSync(path.join(dir, 'check-baseline.json')));
    fs.writeFileSync(path.join(dir, 'b.json'), noAlt('b'));
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "baseline": "check-baseline.json" }\n');

    await lsp.request('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    const shown = await lsp.request('workspace/executeCommand', { command: 'portable-doc.showReport', arguments: [] });
    assert.equal(shown.error, undefined, JSON.stringify(shown.error));
    page = fileURLToPath(shown.result.uri);
    const html = fs.readFileSync(page, 'utf8');
    assert.equal(rows(html), 2, 'the baseline file is not a doc');
    assert.ok(html.includes('new problems: validate 0, lint 1, links 0; 1 baselined problem'), html.slice(0, 2000));
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
    if (page && path.basename(path.dirname(page)).startsWith('portable-doc-health-')) fs.rmSync(path.dirname(page), { recursive: true, force: true });
  }
});
