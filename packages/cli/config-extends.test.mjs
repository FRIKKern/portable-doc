// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's extends: a profile or a shared config in the repo, merged under the file's own keys by
// the one reader lint, check and the language server use; a cycle, a deep chain or a path outside is refused.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { dictionaryOf, readConfig } from './config.js';
import { main } from './index.js';
import { frame, framer, lintOptions, server } from './lsp-core.js';

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const site = 'https://a.example';
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
// A bare URL (bare-url) and a 30-word paragraph (long-paragraph from maxWords 20, not from 50).
const notes = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: site, marks: [{ type: 'link', href: site }] }] }, { type: 'paragraph', content: [{ type: 'text', value: words(30) }] }] };

/** A temp git root holding `files`, each name to a JSON value; its real path. */
function repo(files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'config-extends-')));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
  return dir;
}

const shared = { lint: { ignore: ['bare-url'], maxWords: 50, headingCase: 'sentence' }, exclude: ['drafts/**'] };
const team = () => repo({ 'shared/docs.json': shared, 'site/portable-doc.json': { extends: '../shared/docs.json', lint: { maxWords: 20 } }, 'site/content/notes.json': notes });
const rules = (r) => [...r.stdout.matchAll(/: (?:lint )?([a-z-]+) at /g)].map((m) => m[1]);

test('a shared config gives its rules, and the repo file overrides only what differs', async () => {
  const dir = team();
  const config = readConfig(path.join(dir, 'site'));
  assert.deepEqual(config.lint, { ignore: ['bare-url'], maxWords: 20, headingCase: 'sentence' });
  assert.deepEqual(config.exclude, ['drafts/**']);
  assert.equal(Object.hasOwn(config, 'extends'), false);
  // lint and check see the merge: bare-url left out by the shared file, long-paragraph at the repo's 20 words.
  assert.deepEqual(rules(await call(path.join(dir, 'site'), ['lint', 'content'])), ['long-paragraph']);
  assert.deepEqual(rules(await call(path.join(dir, 'site'), ['check', 'content'])), ['long-paragraph']);
  // The repo's own lint.only replaces the shared lint.ignore rather than clashing with it.
  fs.writeFileSync(path.join(dir, 'site/portable-doc.json'), JSON.stringify({ extends: '../shared/docs.json', lint: { only: ['bare-url'] } }));
  assert.deepEqual(readConfig(path.join(dir, 'site')).lint, { only: ['bare-url'], maxWords: 50, headingCase: 'sentence' });
});

test('the language server sees the merged settings', () => {
  const dir = team();
  const doc = path.join(dir, 'site/content/notes.json');
  const o = lintOptions(doc);
  assert.equal(Number(o.maxWords), 20);
  assert.ok(o.ignore.has('bare-url'));
  assert.equal(o.headingCase, 'sentence');
  const seen = [];
  const decode = framer((m) => seen.push(m));
  const lsp = server((t) => decode(Buffer.from(t)), 'test');
  const uri = pathToFileURL(doc).href;
  lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: JSON.stringify(notes) } } })));
  const codes = seen.filter((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri).flatMap((m) => m.params.diagnostics.map((d) => d.code));
  assert.ok(codes.includes('long-paragraph'), JSON.stringify(codes));
  assert.ok(!codes.includes('bare-url'), JSON.stringify(codes));
});

test('extends: "strict" applies the profile under the file\'s own keys', () => {
  const dir = repo({ 'portable-doc.json': { extends: 'strict', lint: { severity: { 'image-alt': 'warning' } } } });
  const config = readConfig(dir);
  assert.equal(config.lint.headingCase, 'sentence');
  assert.equal(config.lint.severity['heading-jump'], 'error');
  assert.equal(config.lint.severity['image-alt'], 'warning');
  assert.equal(config.budget.sectionWords, 800);
});

test('a cycle is refused naming both files', () => {
  const dir = repo({ 'shared/docs.json': { extends: '../portable-doc.json' }, 'portable-doc.json': { extends: 'shared/docs.json' } });
  assert.throws(() => readConfig(dir), (e) => /extends makes a cycle: .*portable-doc\.json -> .*docs\.json -> .*portable-doc\.json$/.test(e.message));
});

test('a file in the repo whose name starts with two dots is inside it, for extends and lint.dictionaries', () => {
  const dir = repo({ '..team.json': shared, 'portable-doc.json': { extends: '..team.json', lint: { dictionaries: ['..words.txt'] } } });
  fs.writeFileSync(path.join(dir, '..words.txt'), 'harbour\n');
  const config = readConfig(dir);
  assert.deepEqual(config.lint.ignore, ['bare-url']);
  assert.ok(dictionaryOf(config).dictionary.has('harbour'));
});

test('a path outside the repo root, a URL or a chain past five configs is refused', () => {
  const outside = repo({ 'docs.json': shared });
  const dir = repo({});
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ extends: path.relative(dir, path.join(outside, 'docs.json')) }));
  assert.throws(() => readConfig(dir), /extends .*docs\.json is outside the repo/);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ extends: 'https://example.com/docs.json' }));
  assert.throws(() => readConfig(dir), /nothing is fetched/);
  for (let n = 1; n <= 6; n++) fs.writeFileSync(path.join(dir, `c${n}.json`), JSON.stringify(n === 6 ? {} : { extends: `c${n + 1}.json` }));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ extends: 'c1.json' }));
  assert.throws(() => readConfig(dir), /extends reaches more than 5 configs/);
  fs.writeFileSync(path.join(dir, 'c5.json'), '{}');
  assert.doesNotThrow(() => readConfig(dir));
});
