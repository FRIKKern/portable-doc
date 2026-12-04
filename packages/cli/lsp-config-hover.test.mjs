// SPDX-License-Identifier: Apache-2.0
// portable-doc lsp over stdio explains an open portable-doc.json that extends strict: hover on a key shows its
// meaning, default, the value in effect with its source and what this file's own value overrides or repeats;
// completion offers the keys each level lacks, rule names in lint.severity and lint.ignore.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { frame, framer } from './lsp-core.js';
import { ruleInfo } from './lint-explain.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const CONFIG = `${JSON.stringify({ extends: 'strict', lint: { maxWords: 120, headingCase: 'title', ignore: [], severity: { 'heading-jump': 'error' } } }, null, 2)}\n`;

/** The LSP position of offset `at` in `text`. */
const position = (text, at) => {
  const before = text.slice(0, at).split('\n');
  return { line: before.length - 1, character: before.at(-1).length };
};

/** portable-doc lsp over stdio: ask, stop and kill. */
function client(cwd) {
  const child = spawn(process.execPath, [BIN, 'lsp', '--stdio'], { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map();
  child.stdout.on('data', framer((m) => waiting.get(m.id)?.(m)));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  let id = 0;
  const send = (m) => child.stdin.write(frame({ jsonrpc: '2.0', ...m }));
  const ask = (method, params) => {
    const n = ++id;
    const answer = new Promise((resolve) => waiting.set(n, resolve));
    send({ id: n, method, params });
    return answer;
  };
  return {
    send,
    ask,
    async stop() {
      assert.equal((await ask('shutdown')).result, null);
      send({ method: 'exit' });
      return exited;
    },
    kill: () => child.kill(),
  };
}

test('lsp hovers on portable-doc.json keys with meaning, default and source, and completes keys and rule names', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lsp-config-hover-')));
  fs.mkdirSync(path.join(dir, '.git'));
  const file = path.join(dir, 'portable-doc.json');
  fs.writeFileSync(file, CONFIG);
  const uri = pathToFileURL(file).href;
  const lsp = client(os.tmpdir());
  try {
    await lsp.ask('initialize', { processId: null, rootUri: pathToFileURL(dir).href, capabilities: {} });
    lsp.send({ method: 'initialized', params: {} });
    lsp.send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: CONFIG } } });
    const hover = async (key) => (await lsp.ask('textDocument/hover', { textDocument: { uri }, position: position(CONFIG, CONFIG.indexOf(`"${key}"`) + 2) })).result;

    const words = await hover('maxWords');
    const at = CONFIG.indexOf('"maxWords"');
    assert.deepEqual(words.range, { start: position(CONFIG, at), end: position(CONFIG, at + '"maxWords"'.length) }, 'the quoted key');
    assert.equal(words.contents.value, [
      '**lint.maxWords**: The most words a paragraph may have before long-paragraph warns.',
      'Default: `150`',
      'In effect here: `120` (this file)',
      'This file overrides the default `150`; profile strict does not set it.',
    ].join('\n\n'));

    const heading = (await hover('headingCase')).contents.value;
    assert.ok(heading.includes('In effect here: `"title"` (this file)'), heading);
    assert.ok(heading.includes('This file overrides `"sentence"` from profile strict.'), heading);

    const jump = (await hover('heading-jump')).contents.value;
    assert.ok(jump.startsWith(`**lint.severity.heading-jump**: heading-jump: ${ruleInfo('heading-jump').short}.`), jump);
    assert.ok(jump.includes('Default: `"warning"`'), jump);
    assert.ok(jump.includes('This file repeats `"error"` from profile strict.'), jump);

    assert.equal((await hover('lint')).contents.value, '**lint**: The lint choices lint, check and lsp use.', 'an object key has its meaning only');
    assert.equal((await lsp.ask('textDocument/hover', { textDocument: { uri }, position: position(CONFIG, CONFIG.indexOf('120') + 1) })).result, null, 'none on a value');

    const complete = async (after) => (await lsp.ask('textDocument/completion', { textDocument: { uri }, position: position(CONFIG, CONFIG.indexOf(after) + after.length) })).result.items;
    const top = (await complete('{')).map((i) => i.label);
    assert.ok(top.includes('budget') && top.includes('exclude'), top.join());
    assert.ok(!top.includes('lint') && !top.includes('extends'), 'keys already set are left out');
    const lint = await complete('"lint": {');
    assert.ok(lint.some((i) => i.label === 'terms' && i.detail.startsWith('The team\'s words')), 'lint keys with their meaning');
    assert.ok(!lint.some((i) => i.label === 'maxWords'), 'maxWords is set');
    assert.deepEqual(lint.find((i) => i.label === 'words').textEdit.newText, '"words"', 'quoted outside a string');
    const severity = (await complete('"severity": {')).map((i) => i.label);
    assert.ok(severity.includes('long-paragraph') && !severity.includes('heading-jump'), severity.join());
    const ignore = await complete('"ignore": [');
    assert.ok(ignore.some((i) => i.label === 'bare-url' && i.detail === ruleInfo('bare-url').short), 'rule names in lint.ignore');
    assert.equal(await lsp.stop(), 0);
  } finally {
    lsp.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
