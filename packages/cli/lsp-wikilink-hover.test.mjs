import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));

/** portable-doc lsp as a child: send, ask, and the reply to a request. */
function client() {
  const child = lspChild([BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  const waiting = new Map();
  child.stdout.on('data', framer((m) => {
    if (m.id === undefined || m.method !== undefined) return;
    if (waiting.has(m.id)) waiting.get(m.id)(m), waiting.delete(m.id);
    else replies.set(m.id, m);
  }));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  let id = 0;
  return {
    send: (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m })),
    ask(method, params) {
      const n = ++id;
      child.stdin.write(frame({ jsonrpc: '2.0', id: n, method, params }));
      return replies.has(n) ? Promise.resolve(replies.get(n)) : new Promise((resolve) => waiting.set(n, resolve));
    },
    exited,
  };
}

const write = (dir, name, doc) => fs.writeFileSync(path.join(dir, name), JSON.stringify(doc, null, 2));
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see ' }, { type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const index = (targets) => JSON.stringify({ title: 'Index', blocks: targets.map(wiki) }, null, 2);

/** The hover on each [[target]] in `text`, opened as index.json in `dir`, over the stdio server. */
async function hovers(dir, targets) {
  const uri = pathToFileURL(path.join(dir, 'index.json')).href;
  const text = index(targets);
  const lines = text.split('\n');
  const lsp = client();
  try {
    await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
    lsp.send({ method: 'initialized', params: {} });
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } });
    const out = [];
    for (const target of targets) {
      const line = lines.findIndex((l) => l.includes(`"target": ${JSON.stringify(target)}`));
      const character = lines[line].indexOf('"target"') + 12;
      const reply = await lsp.ask('textDocument/hover', { textDocument: { uri }, position: { line, character } });
      out.push(reply.result);
    }
    await lsp.ask('shutdown', null);
    lsp.send({ method: 'exit' });
    assert.equal(await lsp.exited, 0);
    return out;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// The hover's own words, before any diagnostic the server adds under a --- rule.
const own = (hover) => hover.contents.value.split('\n\n---\n\n')[0];

const notes = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-wiki-'));
  write(dir, 'setup.json', {
    title: 'Setup',
    blocks: [
      { type: 'paragraph', text: 'Get the boat ready before the season starts.' },
      { type: 'heading', level: 2, text: 'Install' },
      { type: 'paragraph', text: 'Fit the new mooring line to the bow cleat.' },
      { type: 'heading', level: 2, text: 'Later' },
      { type: 'paragraph', text: 'Check the fenders each week.' },
    ],
  });
  write(dir, 'tides.json', { title: 'Tide tables', blocks: [{ type: 'paragraph', text: 'High water is at noon.' }] });
  return dir;
};

test('lsp hover on [[Setup]] shows setup.json, its title and first words; [[Setup#Install]] the Install section', { timeout: LSP_TIMEOUT_MS }, async () => {
  const [page, section, byTitle] = await hovers(notes(), ['Setup', 'Setup#Install', 'Tide tables']);
  assert.equal(page.contents.kind, 'markdown');
  assert.match(own(page), /^\*\*Setup\*\* in setup\.json\n\nGet the boat ready before the season starts\./);
  assert.equal(own(section), '**Install** (heading, level 2) in setup.json\n\nFit the new mooring line to the bow cleat.');
  assert.doesNotMatch(own(section), /fenders|season/, 'only the words of its own section');
  assert.match(own(byTitle), /^\*\*Tide tables\*\* in tides\.json\n\nHigh water is at noon\./, 'found by title too');
});

test('lsp hover on [[Setp]] says no such note and names Setup', { timeout: LSP_TIMEOUT_MS }, async () => {
  const [dead, far] = await hovers(notes(), ['Setp', 'Quartermaster']);
  assert.equal(own(dead), 'no such note: `[[Setp]]`; the closest is `[[Setup]]`');
  assert.equal(own(far), 'no such note: `[[Quartermaster]]`; no note in this folder has a name close to it');
});

test('lsp hover on [[Setup]] when two notes are titled Setup says ambiguous and names both', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-wiki-'));
  write(dir, 'boat.json', { title: 'Setup', blocks: [{ type: 'paragraph', text: 'The boat.' }] });
  write(dir, 'shed.json', { title: 'Setup', blocks: [{ type: 'paragraph', text: 'The shed.' }] });
  const [both] = await hovers(dir, ['Setup']);
  assert.equal(own(both), 'ambiguous: `[[Setup]]` names 2 notes: boat.json (Setup), shed.json (Setup)');
});
