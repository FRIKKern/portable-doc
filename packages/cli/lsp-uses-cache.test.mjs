// SPDX-License-Identifier: Apache-2.0
// portable-doc lsp's workspace diagnostics over check --cache's file, 50 synthetic docs: with a cache check wrote,
// every doc's problems come back without checking any; a doc edited on disk is the only one checked, and its entry
// is kept in the file, so the next check --cache checks only its links; a cache from another version is ignored.
// Docs checked are counted through a spy on each of check's checks, which the server's diagnostics run too.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RUN } from './commands/check.js';
import { docDiagnostics, frame, server } from './lsp-core.js';
import { main } from './index.js';

// Each check run, as "check file".
const calls = [];
for (const check of Object.keys(RUN)) {
  const real = RUN[check];
  RUN[check] = (file, ...rest) => {
    calls.push(`${check} ${path.basename(file)}`);
    return real(file, ...rest);
  };
}

const name = (i) => `d${String(i).padStart(2, '0')}.json`;
// Every tenth doc has a repeated word; d01 links to d00's Install heading.
function docOf(i, words = i % 10 === 0 ? 'Moor the the boat.' : `Note ${i} on the tide.`) {
  const blocks = [{ type: 'heading', level: 2, text: 'Install' }, { type: 'paragraph', text: words }];
  if (i === 1) blocks.push({ type: 'paragraph', content: [{ type: 'text', value: 'See the install', marks: [{ type: 'link', href: './d00.json#install' }] }] });
  return JSON.stringify({ title: `Doc ${i}`, blocks });
}

/** A folder of 50 docs under docs/, with a portable-doc.json, and check --cache run over it once. */
async function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-uses-cache-')));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{}\n');
  for (let i = 0; i < 50; i += 1) fs.writeFileSync(path.join(dir, 'docs', name(i)), docOf(i));
  await checkCached(dir);
  assert.ok(fs.existsSync(path.join(dir, '.portable-doc-cache.json')), 'check --cache wrote its file');
  return dir;
}

/** check docs --cache run in `dir`: the checks it ran. */
async function checkCached(dir) {
  calls.length = 0;
  const io = { stdout: () => {}, stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    await main(['check', 'docs', '--cache'], io);
  } finally {
    process.chdir(back);
  }
  return calls.splice(0);
}

/** The server in this process, started on `dir` by a client that pulls diagnostics. */
async function lspOn(dir) {
  const seen = [];
  const s = server((text) => seen.push(JSON.parse(text.slice(text.indexOf('\r\n\r\n') + 4))), '0.0.0');
  const send = (m) => s.receive(Buffer.from(frame({ jsonrpc: '2.0', ...m })));
  let id = 0;
  const ask = async (method, params) => {
    const n = ++id;
    send({ id: n, method, params });
    for (let i = 0; i < 100000; i += 1) {
      const m = seen.find((x) => x.id === n);
      if (m) return m.result;
      await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error(`no answer to ${method}`);
  };
  await ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: { textDocument: { diagnostic: {} }, workspace: { diagnostics: {} } } });
  send({ method: 'initialized', params: {} });
  return {
    send,
    /** workspace/diagnostic's reports, by file name, with the checks it ran. */
    async pull() {
      calls.length = 0;
      const { items } = await ask('workspace/diagnostic', { previousResultIds: [] });
      return { calls: calls.splice(0), docs: new Map(items.map((r) => [path.basename(fileURLToPath(r.uri)), r.items])) };
    },
    async stop() {
      assert.equal(await ask('shutdown'), null);
      send({ method: 'exit' });
      assert.equal(await s.done, 0);
    },
  };
}

const codes = (items) => items.map((d) => d.code).sort();

test('lsp takes every unchanged doc\'s problems from check --cache\'s file and keeps an edited doc\'s there', async () => {
  const dir = await folder();
  try {
    const lsp = await lspOn(dir);
    const first = await lsp.pull();
    assert.deepEqual(first.calls, [], 'no doc is checked: each is in the cache');
    assert.deepEqual([...first.docs.keys()].sort(), Array.from({ length: 50 }, (_, i) => name(i)), 'every doc, and neither the cache nor portable-doc.json');
    for (let i = 0; i < 50; i += 1) assert.deepEqual(codes(first.docs.get(name(i))), i % 10 === 0 ? ['repeated-word'] : [], name(i));
    const d10 = path.join(dir, 'docs', name(10));
    assert.deepEqual(first.docs.get(name(10)), docDiagnostics(fs.readFileSync(d10, 'utf8'), d10), 'the cached problems are those a check gives, at the same places');

    // d05 edited on disk: only it is checked again.
    const d05 = path.join(dir, 'docs', name(5));
    const text = docOf(5, 'Tie the the rope.');
    fs.writeFileSync(d05, text);
    lsp.send({ method: 'workspace/didChangeWatchedFiles', params: { changes: [{ uri: pathToFileURL(d05).href, type: 2 }] } });
    const second = await lsp.pull();
    assert.deepEqual(second.calls, ['validate d05.json', 'lint d05.json']);
    assert.deepEqual(codes(second.docs.get(name(5))), ['repeated-word']);
    await lsp.stop();

    // Its entry is in the file, under its new bytes, so the next check --cache looks up only its links.
    const entry = JSON.parse(fs.readFileSync(path.join(dir, '.portable-doc-cache.json'), 'utf8')).docs['docs/d05.json'];
    assert.equal(entry.hash, crypto.createHash('sha256').update(text).digest('hex'));
    assert.deepEqual(entry.problems.lint.map((p) => p.rule), ['repeated-word']);
    assert.deepEqual(await checkCached(dir), ['links d05.json']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('lsp ignores a check cache written by another version and checks every doc', async () => {
  const dir = await folder();
  try {
    const file = path.join(dir, '.portable-doc-cache.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), version: '0.0.1-other' }));
    const lsp = await lspOn(dir);
    const { calls: ran, docs } = await lsp.pull();
    assert.equal(ran.filter((c) => c.startsWith('validate ')).length, 50);
    assert.equal(docs.size, 50);
    await lsp.stop();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
