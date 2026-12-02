// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's JSON Schema holds the keys the config reader takes and no other, at every
// level, and portable-doc lsp publishes the reader's error at the key it names as the file is typed.

import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { configFrom } from './config.js';
import { frame, framer, server } from './lsp-core.js';
import { main } from './index.js';

const FILE = path.join(os.tmpdir(), 'portable-doc-config-schema', 'portable-doc.json');

// The list the reader names when it refuses `config`, as "the <what>: a, b, c".
const named = (config, what) => {
  try {
    configFrom(JSON.stringify(config), FILE);
  } catch (error) {
    const list = new RegExp(`the ${what}: ([^;]+)`).exec(error.message)?.[1];
    assert.ok(list, `no "the ${what}:" in ${error.message}`);
    return list.split(', ').sort();
  }
  assert.fail(`the reader took ${JSON.stringify(config)}`);
};

const keys = (schema) => {
  assert.equal(schema.additionalProperties, false, 'no key beside the listed ones');
  return Object.keys(schema.properties).sort();
};

test('schema --config prints a schema with every key the reader accepts, at every level, and no other', async () => {
  let out = '';
  const status = await main(['schema', '--config'], { stdout: (t) => void (out += t), stderr: (t) => void (out += t), readStdin: async () => '', stdinIsTTY: true });
  assert.equal(status, 0, out);
  const schema = JSON.parse(out);
  assert.equal(schema.$schema, 'http://json-schema.org/draft-07/schema#');
  const { lint, format, budget } = schema.properties;
  assert.deepEqual(keys(schema), named({ zz: 1 }, 'keys'));
  assert.deepEqual(keys(lint), named({ lint: { zz: 1 } }, 'lint keys'));
  assert.deepEqual(keys(format), named({ format: { zz: 1 } }, 'format keys'));
  assert.deepEqual(keys(budget), named({ budget: { zz: 1 } }, 'budget keys'));
  assert.deepEqual(keys(schema.definitions.limits), named({ budget: { paths: { 'a/': { zz: 1 } } } }, 'budget keys'));
  assert.deepEqual([...schema.definitions.rule.enum].sort(), named({ lint: { ignore: ['zz'] } }, 'rules'));
  assert.equal(budget.properties.paths.additionalProperties.$ref, '#/definitions/limits');
  for (const rules of [lint.properties.ignore, lint.properties.only]) assert.equal(rules.items.$ref, '#/definitions/rule');
});

test('schema --config with --type or --ts is a usage error', async () => {
  for (const extra of [['--type', 'heading'], ['--ts']]) {
    let err = '';
    const status = await main(['schema', '--config', ...extra], { stdout: () => {}, stderr: (t) => void (err += t), readStdin: async () => '', stdinIsTTY: true });
    assert.equal(status, 2, err);
  }
});

// The diagnostics the server publishes for a portable-doc.json opened with `text`.
function opened(text) {
  const seen = [];
  const lsp = server((t) => framer((m) => seen.push(m))(Buffer.from(t)), 'test');
  const uri = pathToFileURL(FILE).href;
  lsp.receive(Buffer.from(frame({ jsonrpc: '2.0', method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'json', version: 1, text } } })));
  const sent = seen.filter((m) => m.method === 'textDocument/publishDiagnostics' && m.params.uri === uri);
  assert.equal(sent.length, 1, JSON.stringify(seen));
  return sent[0].params.diagnostics;
}

test('lsp publishes one diagnostic at "lnt", naming lint, as portable-doc.json is typed', () => {
  const list = opened('{\n  "exclude": ["drafts/**"],\n  "lnt": { "ignore": ["bare-url"] }\n}\n');
  assert.equal(list.length, 1, JSON.stringify(list));
  const [d] = list;
  assert.deepEqual(d.range, { start: { line: 2, character: 2 }, end: { line: 2, character: 7 } });
  assert.equal(d.severity, 1);
  assert.match(d.message, /unknown key "lnt".*did you mean "lint"\?/);
});

test('lsp puts a wrong type and a bad rule name at their own lines', () => {
  const wrongType = opened('{\n  "lint": {\n    "maxWords": "many"\n  }\n}\n');
  assert.deepEqual([wrongType.length, wrongType[0].range.start.line], [1, 2]);
  assert.match(wrongType[0].message, /"lint\.maxWords" must be a whole number/);
  const badRule = opened('{\n  "lint": {\n    "ignore": [\n      "bare-url",\n      "bare-ulr"\n    ]\n  }\n}\n');
  assert.deepEqual([badRule.length, badRule[0].range.start], [1, { line: 4, character: 6 }]);
  assert.match(badRule[0].message, /unknown rule "bare-ulr" in lint\.ignore/);
});

test('lsp publishes none for a valid portable-doc.json, bad JSON at its place, and none for one over 1 MiB', () => {
  assert.deepEqual(opened('{\n  "lint": { "only": ["terms"], "terms": { "e-mail": "email" } },\n  "budget": { "docWords": 3000, "paths": { "reference/": { "docWords": 9000 } } }\n}\n'), []);
  const bad = opened('{\n  "lint": {\n}\n');
  assert.deepEqual(bad.map((d) => d.code), ['json']);
  assert.deepEqual(opened(`{ "lnt": 1 }${' '.repeat(1024 * 1024)}`), []);
});
