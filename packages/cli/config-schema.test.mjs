// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's JSON Schema holds the keys the reader takes, no more and no fewer, and
// portable-doc lsp reports an open portable-doc.json's error at the key it names.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { parseConfig } from './config.js';
import { configSchema } from './config-schema.js';
import { main } from './index.js';
import { configDiagnostics } from './lsp-config.js';
import { frame, framer, server } from './lsp-core.js';

const run = async (args) => {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  return { status: await main(args, io), ...r };
};

/** The keys the reader names when it refuses an unknown one in `data`: its own list, not the schema's. */
const readerKeys = (data) => {
  try {
    parseConfig(data);
  } catch (error) {
    const m = /; the (?:\w+ )?keys: (.*)$/.exec(error.message);
    assert.ok(m, error.message);
    return m[1].split(', ').sort();
  }
  assert.fail(`the reader took ${JSON.stringify(data)}`);
};
const keysOf = (node) => Object.keys(node.properties).sort();

test('schema --config prints a schema with every key the reader accepts and no other', async () => {
  const r = await run(['schema', '--config']);
  assert.equal(r.status, 0, r.stderr);
  const schema = JSON.parse(r.stdout);
  assert.deepEqual(schema, configSchema());
  const defs = schema.definitions;
  assert.deepEqual(keysOf(schema), readerKeys({ zz: 1 }));
  assert.deepEqual(keysOf(defs.lint), readerKeys({ lint: { zz: 1 } }));
  assert.deepEqual(keysOf(defs.format), readerKeys({ format: { zz: 1 } }));
  assert.deepEqual(keysOf(defs.lsp), readerKeys({ lsp: { zz: 1 } }));
  assert.deepEqual(defs.lsp.properties.onSave.items.enum, ['format', 'toc', 'fix']);
  assert.deepEqual(keysOf(defs.budget), readerKeys({ budget: { zz: 1 } }));
  assert.deepEqual(keysOf(defs.limits), readerKeys({ budget: { paths: { 'ref/': { zz: 1 } } } }));
  for (const node of [schema, defs.lint, defs.format, defs.lsp, defs.budget, defs.limits]) assert.equal(node.additionalProperties, false);
  // Every rule the reader takes, and only those: a rule outside the enum is refused.
  for (const rule of defs.rule.enum) assert.doesNotThrow(() => parseConfig({ lint: { ignore: [rule] } }));
  assert.throws(() => parseConfig({ lint: { ignore: ['no-such-rule'] } }), /unknown rule/);
  assert.equal((await run(['schema', '--config', '--ts'])).status, 2);
});

test('the VS Code example maps portable-doc.json to the committed config schema, which is what schema --config prints', () => {
  const dir = new URL('../../examples/vscode/', import.meta.url);
  const entries = JSON.parse(fs.readFileSync(new URL('.vscode/settings.json', dir), 'utf8'))['json.schemas'];
  const entry = entries.find((e) => e.fileMatch?.includes('portable-doc.json'));
  assert.equal(entry?.url, './portable-doc.config.schema.json', JSON.stringify(entries));
  assert.deepEqual(JSON.parse(fs.readFileSync(new URL(entry.url, dir), 'utf8')), configSchema(), 'run: npx portable-doc schema --config -o examples/vscode/portable-doc.config.schema.json');
});

const TYPO = '{\n  "exclude": ["drafts/**"],\n  "lnt": { "ignore": ["bare-url"] }\n}\n';

test('configDiagnostics: one error at the misspelt key naming the closest, at a wrong value and a bad rule, none for a valid config', () => {
  const [d, ...more] = configDiagnostics(TYPO);
  assert.equal(more.length, 0);
  assert.deepEqual(d.range, { start: { line: 2, character: 2 }, end: { line: 2, character: 7 } });
  assert.equal(d.severity, 1);
  assert.match(d.message, /unknown key "lnt" \(did you mean "lint"\?\)/);
  const at = (text) => configDiagnostics(text).map((x) => [x.range.start.line, x.message]);
  assert.deepEqual(at('{\n  "lint": {\n    "maxWords": 5\n  }\n}'), [[2, '"lint.maxWords" must be a whole number from 20']]);
  assert.match(at('{\n  "lint": {\n    "only": [\n      "image-alt",\n      "bare-ur"\n    ]\n  }\n}')[0].join(' '), /^4 unknown rule "bare-ur" in lint.only/);
  assert.deepEqual(at('{\n  "budget": { "paths": {\n    "ref.v2/": { "docWrds": 3 } } }\n}').map(([line]) => line), [2]);
  assert.deepEqual(configDiagnostics('{ "lint": { "ignore": ["bare-url"], "headingCase": "title" }, "format": { "canonical": true }, "budget": { "docWords": 3000 }, "lsp": { "onSave": ["format", "toc"] } }'), []);
  assert.deepEqual(at('{\n  "lsp": {\n    "onSave": ["lint"]\n  }\n}').map(([line]) => line), [2]);
  assert.equal(configDiagnostics(`{ "exclude": ["${'a'.repeat(1024 * 1024)}"] }`)[0].message, 'portable-doc.json is over 1 MB, so it is not read');
});

test('a config with "lnt" opened in the LSP publishes one diagnostic at that key naming lint; a valid config publishes none', async () => {
  const seen = [];
  const read = framer((m) => seen.push(m));
  const lsp = server((text) => read(Buffer.from(text)), 'test');
  const send = (m) => lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', ...m })));
  const uri = 'file:///tmp/portable-doc-config-schema-test/portable-doc.json';
  const published = () => seen.filter((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri).at(-1)?.params.diagnostics;
  send({ id: 1, method: 'initialize', params: { processId: null, rootUri: null, capabilities: {} } });
  send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text: TYPO } } });
  const list = published();
  assert.equal(list.length, 1, JSON.stringify(list));
  assert.equal(list[0].range.start.line, 2);
  assert.match(list[0].message, /"lint"/);
  send({ method: 'textDocument/didChange', params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: TYPO.replace('lnt', 'lint') }] } });
  assert.deepEqual(published(), []);
  send({ id: 2, method: 'shutdown' });
  send({ method: 'exit' });
  assert.equal(await lsp.done, 0);
});
