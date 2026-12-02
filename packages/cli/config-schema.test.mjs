// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's JSON Schema is the reader's own key tables: schema --config prints every key the reader
// takes and no other, and portable-doc lsp runs the reader on an open portable-doc.json, its error at the key.

import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { BUDGET_KEYS } from './budget.js';
import { FORMAT_KEYS, KEYS, LINT_KEYS, parseConfig } from './config.js';
import { main } from './index.js';
import { frame, framer, server } from './lsp-core.js';

async function printed(...args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

// A value the reader takes for each key the schema names, by its path; one with no value here fails the test.
const SAMPLES = {
  'lint.ignore': ['bare-url'],
  'lint.only': ['heading-jump'],
  'lint.maxWords': 120,
  'lint.maxSentenceWords': 30,
  'lint.terms': { 'e-mail': 'email' },
  'lint.headingCase': 'sentence',
  exclude: ['drafts/**'],
  'format.canonical': true,
  'budget.docWords': 3000,
  'budget.docMinutes': 12,
  'budget.sectionWords': 800,
  'budget.sectionMinutes': 4,
  'budget.paths': { 'reference/': { docWords: 10000 } },
};

/** Each leaf key path the schema's object properties name, nested objects opened (budget.paths is a leaf). */
const leaves = (node, at = []) =>
  Object.entries(node.properties ?? {}).flatMap(([key, child]) => (child.properties && key !== 'paths' ? leaves(child, [...at, key]) : [[...at, key].join('.')]));

test('schema --config prints a schema with every key the reader accepts and no other', async () => {
  const r = await printed('schema', '--config');
  assert.equal(r.status, 0, r.stderr);
  const schema = JSON.parse(r.stdout);
  assert.equal(schema.$schema, 'http://json-schema.org/draft-07/schema#');
  const keys = (node) => Object.keys(node.properties).sort();
  assert.deepEqual(keys(schema), [...KEYS].sort());
  assert.deepEqual(keys(schema.properties.lint), [...LINT_KEYS].sort());
  assert.deepEqual(keys(schema.properties.format), [...FORMAT_KEYS].sort());
  assert.deepEqual(keys(schema.properties.budget), [...BUDGET_KEYS, 'paths'].sort());
  assert.deepEqual(Object.keys(schema.properties.budget.properties.paths.additionalProperties.properties).sort(), [...BUDGET_KEYS].sort());
  for (const node of [schema, schema.properties.lint, schema.properties.format, schema.properties.budget]) assert.equal(node.additionalProperties, false);
  // Every key the schema names, given a value, is one the reader takes.
  const paths = leaves(schema);
  assert.deepEqual(paths.filter((p) => !Object.hasOwn(SAMPLES, p)), [], 'a SAMPLES value for each schema key');
  for (const p of paths) {
    const [top, key] = p.split('.');
    const config = key === undefined ? { [top]: SAMPLES[p] } : { [top]: { [key]: SAMPLES[p] } };
    assert.doesNotThrow(() => parseConfig(config), p);
  }
  // And a key it does not name, at each level, the reader refuses.
  for (const config of [{ lnt: {} }, { lint: { ignor: [] } }, { format: { pretty: true } }, { budget: { words: 1 } }]) assert.throws(() => parseConfig(config), /unknown key/);
  assert.deepEqual(JSON.parse((await printed('schema', '--config')).stdout), schema, 'the same bytes each run');
  assert.equal((await printed('schema', '--config', '--ts')).status, 2);
});

/** The diagnostics the server publishes for `text` opened as `file`. */
function opened(file, text) {
  const out = [];
  const read = framer((m) => out.push(m));
  const lsp = server((t) => read(Buffer.from(t)), '0.0.0');
  const uri = pathToFileURL(file).href;
  lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } })));
  const published = out.filter((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
  assert.equal(published.length, 1);
  return published[0].params.diagnostics;
}

const configFile = path.resolve('no-such-folder-for-config-schema-test', 'portable-doc.json');

test('a config with "lnt" instead of "lint" opened in the LSP publishes one diagnostic at that key naming lint', () => {
  const text = '{\n  "exclude": ["drafts/**"],\n  "lnt": { "ignore": ["bare-url"] }\n}\n';
  const list = opened(configFile, text);
  assert.equal(list.length, 1, JSON.stringify(list));
  const [d] = list;
  assert.deepEqual([d.severity, d.code, d.range.start], [1, 'config', { line: 2, character: 2 }]);
  assert.match(d.message, /^unknown key "lnt"; the keys: lint, exclude, format, budget\. Did you mean "lint"\?$/);
});

test('a wrong value or an unknown rule is reported at its own key; nested keys too', () => {
  const at = (text) => opened(configFile, text).map((d) => [d.range.start.line, d.message]);
  assert.deepEqual(at('{\n  "lint": {\n    "maxWords": 5\n  }\n}'), [[2, '"lint.maxWords" must be a whole number from 20']]);
  const [[line, message]] = at('{\n  "lint": {\n    "ignore": [\n      "heading-jump",\n      "bare-ur"\n    ]\n  }\n}');
  assert.equal(line, 4);
  assert.match(message, /^unknown rule "bare-ur" in lint\.ignore; .*Did you mean "bare-url"\?$/);
  assert.deepEqual(at('{\n  "budget": {\n    "paths": {\n      "v1.2/": {\n        "docWords": 0\n      }\n    }\n  }\n}').map(([l]) => l), [4]);
});

test('a valid config publishes none; bad JSON gets the JSON error, and one of 1 MiB or more is not read', () => {
  assert.deepEqual(opened(configFile, JSON.stringify({ lint: { only: ['heading-jump'], headingCase: 'title' }, exclude: [], format: { canonical: true }, budget: { docWords: 3000 } }, null, 2)), []);
  assert.deepEqual(opened(configFile, '{ "lint": ').map((d) => d.code), ['json']);
  assert.deepEqual(opened(configFile, `{ "lnt": {}, "x": "${'a'.repeat(1024 * 1024)}" }`), []);
  // Another .json file with the same mistake is not a config, so it gets no config check.
  assert.deepEqual(opened(path.resolve('no-such-folder-for-config-schema-test', 'other.json'), '{ "lnt": {} }'), []);
});
