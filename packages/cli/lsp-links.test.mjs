import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { frame, framer } from './lsp-core.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MAX_LINK_CHECKS, documentLinks, linkDiagnostics } from './lsp-links.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
// Any fetch the server makes is written to stderr, so the test sees that it never asked the web.
const STUB = `data:text/javascript,${encodeURIComponent("globalThis.fetch = async () => { process.stderr.write('FETCHED\\n'); throw new Error('no fetch'); };")}`;

/** portable-doc lsp as a child with fetch stubbed: send, ask, next(predicate), its stderr and its exit. */
function client() {
  const child = lspChild(['--import', STUB, BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const seen = [];
  const waiting = [];
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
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
    stderr: () => stderr,
    exited,
  };
}

const link = (text, href) => `{ "type": "text", "value": "${text}", "marks": [{ "type": "link", "href": "${href}" }] }`;
const para = (text, href) => `    { "type": "paragraph", "content": [${link(text, href)}] }`;
const rows = [
  '{',
  '  "blocks": [',
  '    { "type": "heading", "level": 2, "text": "Setup" },',
  `${para('setup', '#setup')},`,
  `${para('other', './other.json')},`,
  `${para('tides', 'https://example.com/tides')},`,
  `${para('nowhere', '#nowhere')},`,
  para('missing', './missing.json'),
  '  ]',
  '}',
];

test('lsp gives a target for each link and a dead-link warning for each #anchor or .json path that names nothing, without fetching', { timeout: LSP_TIMEOUT_MS }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-links-'));
  fs.writeFileSync(path.join(dir, 'other.json'), '{ "blocks": [{ "type": "paragraph", "text": "Other" }] }\n');
  const uri = pathToFileURL(path.join(dir, 'guide.json')).href;
  const lsp = client();
  const init = await lsp.ask('initialize', { processId: null, rootUri: null, capabilities: {} });
  assert.ok(init.result.capabilities.documentLinkProvider);
  lsp.send({ method: 'initialized', params: {} });
  const published = lsp.next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
  lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: rows.join('\n') } } });

  const dead = (await published).params.diagnostics.filter((d) => d.code === 'dead-link');
  assert.deepEqual(
    dead.map((d) => [d.range.start.line, d.severity]),
    [
      [6, 2],
      [7, 2],
    ],
  );
  assert.match(dead[0].message, /#nowhere/);
  assert.match(dead[1].message, /\.\/missing\.json/);

  const links = (await lsp.ask('textDocument/documentLink', { textDocument: { uri } })).result;
  const byLine = new Map(links.map((l) => [l.range.start.line, l.target]));
  assert.equal(byLine.get(3), `${uri}#L3`, '#setup goes to the heading on line 3');
  assert.equal(byLine.get(4), pathToFileURL(path.join(dir, 'other.json')).href);
  assert.equal(byLine.get(5), 'https://example.com/tides');
  assert.equal(byLine.has(6), false, 'a #anchor that names nothing has no target');
  const start = rows[3].indexOf('"#setup"') + 1;
  assert.deepEqual(links.find((l) => l.range.start.line === 3).range, { start: { line: 3, character: start }, end: { line: 3, character: start + '#setup'.length } });

  assert.equal((await lsp.ask('shutdown')).result, null);
  lsp.send({ method: 'exit' });
  assert.equal(await lsp.exited, 0);
  assert.doesNotMatch(lsp.stderr(), /FETCHED/, 'no web address is fetched');
});

test('at most MAX_LINK_CHECKS links are checked per change', { timeout: LSP_TIMEOUT_MS }, () => {
  const blocks = Array.from({ length: MAX_LINK_CHECKS + 10 }, () => ({ type: 'paragraph', content: [{ type: 'text', value: 'x', marks: [{ type: 'link', href: '#nowhere' }] }] }));
  assert.equal(linkDiagnostics(JSON.stringify({ blocks }), null).length, MAX_LINK_CHECKS);
});

test('document links answer in linear time on 5,000 #anchor links that name nothing and 5,000 that name one heading', { timeout: LSP_TIMEOUT_MS }, () => {
  const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'x', marks: [{ type: 'link', href }] }] });
  const blocks = [{ type: 'heading', level: 2, text: 'H' }, { type: 'paragraph', id: 'top', text: 'Top' }];
  for (let i = 0; i < 5000; i++) blocks.push(linked('#nope'), linked('#h'));
  blocks.push(linked('#top'), linked('#nope-2'));
  // One block a line, as an editor holds a doc: the heading is on line 1, the block with id top on line 2.
  const text = `{"blocks": [\n${blocks.map((b) => JSON.stringify(b)).join(',\n')}\n]}\n`;
  const links = underBudget(1000, () => documentLinks(text, 'file:///d.json'));
  assert.equal(links.length, 5001, 'each #h link and the #top link have a target; #nope and #nope-2 have none');
  assert.equal(links.filter((l) => l.target === 'file:///d.json#L2').length, 5000, '#h goes to the heading');
  assert.equal(links.at(-1).target, 'file:///d.json#L3', '#top goes to the block with that id');
  assert.equal(links.at(-1).range.start.line, 10003);
});

test('links and dead-link warnings stay linear on 20,000 headings with the same words', { timeout: LSP_TIMEOUT_MS }, () => {
  const blocks = Array.from({ length: 20000 }, () => ({ type: 'heading', level: 2, text: 'a' }));
  blocks.push({ type: 'paragraph', content: [{ type: 'text', value: 'x', marks: [{ type: 'link', href: '#a-20000' }] }] });
  blocks.push({ type: 'paragraph', content: [{ type: 'text', value: 'x', marks: [{ type: 'link', href: '#a-20001' }] }] });
  const text = `{"blocks": [\n${blocks.map((b) => JSON.stringify(b)).join(',\n')}\n]}\n`;
  const links = underBudget(1000, () => documentLinks(text, 'file:///d.json'));
  assert.deepEqual(links.map((l) => l.target), ['file:///d.json#L20001'], 'the 20,000th heading is a-20000, on line 20,000 (0-based 19,999 + the opening line)');
  const dead = underBudget(1000, () => linkDiagnostics(text, null));
  assert.deepEqual(dead.map((d) => d.range.start.line), [20002], 'only #a-20001 names nothing');
});
