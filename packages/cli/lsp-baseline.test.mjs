// SPDX-License-Identifier: Apache-2.0
// portable-doc lsp honours check's baseline: a problem check --write-baseline recorded is a Hint marked (baseline),
// a new one keeps its severity, and an edit to the baseline file shows on the next publish.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LSP_TIMEOUT_MS, lspChild } from '../../scripts/lib/lsp-child.mjs';
import { fingerprints } from './check-gitlab.js';
import { BASELINE_MAX, baselines } from './lsp-baseline.js';
import { frame, framer } from './lsp-core.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const CODES = ['heading-jump', 'empty-paragraph'];
const HINT = 4;
const WARNING = 2;

/** portable-doc lsp as a child in `cwd` with `args`: send, ask, the next diagnostics it publishes for a uri (those in CODES), stop and kill. */
function client(cwd, args = []) {
  const child = lspChild([BIN, 'lsp', '--stdio', ...args], { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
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
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const ask = (method, params) => {
    const n = ++id;
    send({ id: n, method, params });
    return next((m) => m.id === n);
  };
  return {
    send,
    ask,
    start: async () => (await ask('initialize', { processId: null, rootUri: null, capabilities: {} }), send({ method: 'initialized', params: {} })),
    open: (uri, text) => send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } }),
    published: (uri, all = false) => next((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri).then((m) => m.params.diagnostics.filter((d) => all || CODES.includes(d.code))),
    async stop() {
      assert.equal((await ask('shutdown')).result, null);
      send({ method: 'exit' });
      return exited;
    },
    kill: () => child.kill(),
  };
}

const heading = (level, text) => ({ type: 'heading', level, text });
// An h2 then an h4: a heading-jump at /blocks/1.
const OLD = { blocks: [heading(2, 'Moorings'), heading(4, 'Fees')] };
// The same doc with an empty paragraph after: a new problem, empty-paragraph at /blocks/2.
const NOW = { blocks: [...OLD.blocks, { type: 'paragraph', content: [] }] };
const text = (doc) => `${JSON.stringify(doc, null, 2)}\n`;

/** A real folder holding guide.json (OLD) and the baseline check --write-baseline writes for it, run from there. */
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-baseline-')));
  fs.writeFileSync(path.join(dir, 'guide.json'), text(OLD));
  const r = spawnSync(process.execPath, [BIN, 'check', 'guide.json', '--write-baseline', 'check-baseline.json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const entries = JSON.parse(fs.readFileSync(path.join(dir, 'check-baseline.json'), 'utf8'));
  assert.ok(entries.some((e) => e.rule === 'heading-jump' && e.path === '/blocks/1'), 'check recorded the heading-jump');
  return { dir, uri: pathToFileURL(path.join(dir, 'guide.json')).href, baseline: path.join(dir, 'check-baseline.json') };
}

test('lsp shows a problem in portable-doc.json\'s baseline as a Hint marked (baseline), a new one as a Warning, and follows edits to the baseline', { timeout: LSP_TIMEOUT_MS }, async () => {
  const { dir, uri, baseline } = folder();
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "baseline": "check-baseline.json" }\n');
  const lsp = client(os.tmpdir());
  try {
    await lsp.start();
    lsp.open(uri, text(NOW));
    const [jump, empty, ...rest] = await lsp.published(uri);
    assert.deepEqual(rest, []);
    assert.equal(jump.code, 'heading-jump');
    assert.equal(jump.severity, HINT, 'the recorded problem is a Hint');
    assert.match(jump.message, / \(baseline\)$/);
    assert.equal(jump.range.start.line, 7, 'still at its block');
    assert.equal(empty.code, 'empty-paragraph');
    assert.equal(empty.severity, WARNING, 'the new problem keeps its severity');
    assert.doesNotMatch(empty.message, /baseline/);

    fs.writeFileSync(baseline, '[]\n');
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: pathToFileURL(baseline).href, type: 2 }] } });
    const again = await lsp.published(uri);
    assert.deepEqual(again.map((d) => [d.code, d.severity]), [['heading-jump', WARNING], ['empty-paragraph', WARNING]], 'dropped from the baseline, it is a Warning again');
    assert.doesNotMatch(again[0].message, /baseline/);
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('lsp --baseline <file> takes paths from the folder it starts in, and the baseline file itself gets no diagnostics', { timeout: LSP_TIMEOUT_MS }, async () => {
  const { dir, uri, baseline } = folder();
  const lsp = client(dir, ['--baseline', 'check-baseline.json']);
  try {
    await lsp.start();
    lsp.open(uri, text(OLD));
    assert.deepEqual((await lsp.published(uri)).map((d) => [d.code, d.severity]), [['heading-jump', HINT]]);
    const at = pathToFileURL(baseline).href;
    lsp.open(at, fs.readFileSync(baseline, 'utf8'));
    assert.deepEqual(await lsp.published(at, true), [], 'the baseline is not checked as a doc');
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a baseline of 5 MiB or more hides nothing; under it, the same file read again does', { timeout: LSP_TIMEOUT_MS }, () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-baseline-')));
  try {
    const file = path.join(dir, 'guide.json');
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{ "baseline": "base.json" }\n');
    const found = [{ check: 'lint', rule: 'heading-jump', path: '/blocks/1', severity: WARNING, message: 'h2 is followed by h4' }];
    const [fingerprint] = fingerprints([{ file: 'guide.json', ...found[0] }], new Map());
    const entry = JSON.stringify([{ file: 'guide.json', check: 'lint', rule: 'heading-jump', path: '/blocks/1', fingerprint }]);
    const held = baselines(undefined);
    fs.writeFileSync(path.join(dir, 'base.json'), entry + ' '.repeat(BASELINE_MAX - entry.length));
    assert.deepEqual(held.hold(found, file), found, 'at the limit it is not read');
    fs.writeFileSync(path.join(dir, 'base.json'), entry);
    assert.equal(held.hold(found, file)[0].severity, HINT, 'a smaller file is read again');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
