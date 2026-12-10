// SPDX-License-Identifier: Apache-2.0
// portable-doc lsp's backlink lenses (lsp-backlinks.js), over the stdio server: line 0 of a doc reads how many links
// from other docs in the workspace name it, as graph resolves them (relative links, #anchors, [[wikilinks]]), a heading
// those links reach reads "N links here", the lens's command lists the linking places, and an edit moves the count.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask(method, params) for its reply, next(match) for the next message that matches. */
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
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const next = (match) => new Promise((resolve) => (waiting.push({ match, resolve }), settle()));
  let id = 0;
  return {
    send,
    next,
    ask(method, params) {
      const n = ++id;
      send({ id: n, method, params });
      return next((m) => m.id === n && m.method === undefined);
    },
    exited,
    kill: () => child.kill(),
  };
}

const heading = (text) => JSON.stringify({ type: 'heading', level: 2, text });
const para = (text) => JSON.stringify({ type: 'paragraph', text });
const link = (text, href) => JSON.stringify({ type: 'paragraph', content: [{ type: 'text', value: text, marks: [{ type: 'link', href }] }] });
const wiki = (target) => JSON.stringify({ type: 'paragraph', content: [{ type: 'text', value: 'see ' }, { type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
// One block a line from line 2, so block N sits on line N + 2.
const doc = (title, ...blocks) => `{ "title": "${title}",\n  "blocks": [\n    ${blocks.join(',\n    ')}\n  ]\n}\n`;
const GUIDE = doc('Guide', heading('Install'), para('Run the installer.'), heading('Use'), para('Open it.'));
const INTRO = doc('Intro', link('the guide', './guide.json'));
const NOTES = doc('Notes', heading('Later'), wiki('Guide'));
const SETUP = doc('Setup', link('install steps', './guide.json#install'));
const INTRO_UNLINKED = doc('Intro', para('No links now.'));

test('lsp lenses a doc with its backlinks and a linked heading with its links here, lists them on click, and follows edits', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-backlinks-')));
  const lsp = client();
  try {
    for (const [name, text] of [['guide.json', GUIDE], ['intro.json', INTRO], ['notes.json', NOTES], ['setup.json', SETUP]]) fs.writeFileSync(path.join(dir, name), text);
    const uri = (name) => pathToFileURL(path.join(dir, name)).href;
    const published = (u) => (m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === u;
    const lenses = async (u) => (await lsp.ask('textDocument/codeLens', { textDocument: { uri: u } })).result.filter((l) => / backlinks?$| here$/.test(l.command.title));
    const places = async (args) => (await lsp.ask('workspace/executeCommand', { command: 'portable-doc.showBacklinks', arguments: args })).result.map((p) => [path.basename(fileURLToPath(p.uri)), p.range.start.line, p.text]).sort();

    const init = await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    assert.ok(init.result.capabilities.executeCommandProvider.commands.includes('portable-doc.showBacklinks'));
    lsp.send({ method: 'initialized', params: {} });

    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('guide.json'), languageId: 'json', version: 1, text: GUIDE } } });
    await lsp.next(published(uri('guide.json')));
    // Two docs link guide.json (a link and a [[Guide]] wikilink) and one links guide.json#install: 3 on line 0, 1 above Install, none above Use.
    const shown = await lenses(uri('guide.json'));
    assert.deepEqual(
      shown.map((l) => [l.range.start.line, l.command.title, l.command.command, l.command.arguments]),
      [
        [0, '3 backlinks', 'portable-doc.showBacklinks', [uri('guide.json'), null]],
        [2, '1 link here', 'portable-doc.showBacklinks', [uri('guide.json'), 'install']],
      ],
    );

    // Running a lens's command lists the linking places: doc, line and the link's words.
    assert.deepEqual(await places(shown[0].command.arguments), [
      ['intro.json', 2, 'the guide'],
      ['notes.json', 3, 'Guide'],
      ['setup.json', 2, 'install steps'],
    ]);
    assert.deepEqual(await places(shown[1].command.arguments), [['setup.json', 2, 'install steps']]);

    // A doc nobody links to reads "no backlinks", with nothing to run.
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('setup.json'), languageId: 'json', version: 1, text: SETUP } } });
    await lsp.next(published(uri('setup.json')));
    assert.deepEqual((await lenses(uri('setup.json'))).map((l) => [l.range.start.line, l.command.title, l.command.command]), [[0, 'no backlinks', '']]);

    // Editing a linking doc so its link is gone moves the count, with no file written.
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri: uri('intro.json'), languageId: 'json', version: 1, text: INTRO } } });
    await lsp.next(published(uri('intro.json')));
    lsp.send({ method: 'textDocument/didChange', params: { textDocument: { uri: uri('intro.json'), version: 2 }, contentChanges: [{ text: INTRO_UNLINKED }] } });
    await lsp.next(published(uri('intro.json')));
    assert.deepEqual((await lenses(uri('guide.json'))).map((l) => l.command.title), ['2 backlinks', '1 link here']);
    assert.deepEqual(await places([uri('guide.json'), null]), [
      ['notes.json', 3, 'Guide'],
      ['setup.json', 2, 'install steps'],
    ]);

    assert.equal((await lsp.ask('shutdown')).result, null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
