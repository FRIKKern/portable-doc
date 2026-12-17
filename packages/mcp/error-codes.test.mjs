// SPDX-License-Identifier: Apache-2.0
// Every MCP tool error names why by a code from ERROR_CODES (tool-kit.js): InvalidParams carries it
// as data.code, a tool error result as { error: { code, message } }. An agent branches on the code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { ERRORS_END, ERRORS_START, FILE, errorBlock, parts } from './readme.mjs';
import { ERROR_CODES, MAX_REPLY_BYTES, bad, result, toolError } from './tool-kit.js';
import { REQUEST } from './test/request.mjs';
import { callTool } from './tools.js';

const BIN = fileURLToPath(new URL('bin/portable-doc-mcp.mjs', import.meta.url));
const para = (value) => ({ id: 'p', type: 'paragraph', content: [{ type: 'text', value }] });
const DOC = { blocks: [para('The dock opens at six.')] };
const NOT_DOCS = ['guide', 42, null, { title: 'no blocks' }, { blocks: 'not a list' }];

/** The code a call failed with: InvalidParams' data.code, or a tool error result's error.code. */
async function codeOf(name, args) {
  let reply;
  try {
    reply = await callTool({}, name, args);
  } catch (error) {
    assert.ok(error instanceof McpError, `${name}: ${error}`);
    assert.equal(error.code, ErrorCode.InvalidParams, `${name}: ${error.message}`);
    return error.data?.code;
  }
  assert.equal(reply.isError, true, `${name} answered ${reply.content[0].text.slice(0, 200)}`);
  return reply.structuredContent.error.code;
}

test('a doc that is not a doc is not_a_doc: validate says so in its errors, render and lint refuse with the code', async () => {
  for (const doc of NOT_DOCS) {
    const checked = (await callTool({}, 'validate', { doc })).structuredContent;
    assert.deepEqual([checked.ok, checked.errors[0].code], [false, 'not_a_doc'], JSON.stringify(doc));
    assert.equal(await codeOf('render', { doc, format: 'markdown' }), 'not_a_doc', JSON.stringify(doc));
    assert.equal(await codeOf('lint', { doc }), 'not_a_doc', JSON.stringify(doc));
  }
});

test('a reply over MAX_REPLY_BYTES is a tool error too_large, with the same JSON in content', () => {
  const reply = result({ text: 'x'.repeat(MAX_REPLY_BYTES) }, false, 'probe');
  assert.equal(reply.isError, true);
  assert.deepEqual(Object.keys(reply.structuredContent.error), ['code', 'message']);
  assert.equal(reply.structuredContent.error.code, 'too_large');
  assert.match(reply.structuredContent.error.message, /^the probe reply would be \d+ bytes, over the \d+ one reply may carry/);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
});

test('lists over their count are too_many, unknown formats unknown_format, unknown names unknown_name', async () => {
  const many = Array.from({ length: 201 }, (_, i) => ({ name: `d${i}.json`, doc: DOC }));
  assert.equal(await codeOf('diff', { a: many, b: many.slice(0, 1) }), 'too_many');
  assert.equal(await codeOf('render', { doc: DOC, format: 'pdf' }), 'unknown_format');
  assert.equal(await codeOf('import', { text: '# Hi', format: 'nope' }), 'unknown_format');
  assert.equal(await codeOf('no_such_tool', {}), 'unknown_name');
  assert.equal(await codeOf('find', { doc: DOC, type: 'paragrap' }), 'unknown_name');
});

test('matching past its time limit is time_limit; any other bad argument is bad_argument', async () => {
  assert.equal(await codeOf('find', { doc: [para(`${'a'.repeat(30)}!`)], regex: '(a+)+$' }), 'time_limit');
  assert.equal(await codeOf('validate', { doc: DOC, explain: 'yes' }), 'bad_argument');
});

test('a code the table lacks cannot be sent', () => {
  assert.throws(() => bad('x', 'nope'), /no tool error code "nope" in ERROR_CODES/);
  assert.throws(() => toolError('too_big', 'x'), /no tool error code "too_big" in ERROR_CODES/);
  assert.equal(bad('x').data.code, 'bad_argument');
});

test('every code the tool sources name is in ERROR_CODES', () => {
  const dir = new URL('./', import.meta.url);
  const files = [...fs.readdirSync(dir).filter((f) => f.endsWith('.js')), ...fs.readdirSync(new URL('tools/', dir)).map((f) => `tools/${f}`)];
  const used = new Set();
  for (const file of files) {
    const text = fs.readFileSync(new URL(file, dir), 'utf8');
    for (const m of text.matchAll(/\bbad\([^\n]*?, '([a-z_]+)'\)/g)) used.add(m[1]);
    for (const m of text.matchAll(/\btoolError\('([a-z_]+)'/g)) used.add(m[1]);
  }
  for (const code of ['not_a_doc', 'too_large', 'too_deep', 'too_many', 'time_limit', 'unknown_format', 'unknown_name']) assert.ok(used.has(code), `no tool source sends ${code}`);
  assert.deepEqual([...used].filter((code) => !Object.hasOwn(ERROR_CODES, code)), []);
});

test("the README's error table is what readme.mjs writes from ERROR_CODES", () => {
  const { inside } = parts(fs.readFileSync(FILE, 'utf8'), ERRORS_START, ERRORS_END);
  assert.equal(inside, errorBlock(), 'stale: run node packages/mcp/readme.mjs');
  for (const code of Object.keys(ERROR_CODES)) assert.ok(inside.includes(`| \`${code}\` |`), code);
});

test('over stdio, the InvalidParams error keeps its type and carries the code as data', async () => {
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN], stderr: 'pipe' }), REQUEST);
  try {
    const error = await client.callTool({ name: 'render', arguments: { doc: 'guide' } }, undefined, REQUEST).then(() => null, (e) => e);
    assert.ok(error instanceof McpError, String(error));
    assert.deepEqual([error.code, error.data], [ErrorCode.InvalidParams, { code: 'not_a_doc' }]);
  } finally {
    await client.close();
  }
});
