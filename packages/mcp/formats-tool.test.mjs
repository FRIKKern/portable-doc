// SPDX-License-Identifier: Apache-2.0
// The formats tool: the list portable-doc formats --json prints, from the same function, with no arguments.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { formatList } from '../cli/commands/formats.js';
import { TOOLS, callTool } from './tools.js';

test('MCP formats gives { formats } equal to formats --json', async () => {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['formats', '--json'], io), 0);
  const reply = await callTool({}, 'formats', {});
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, { formats: JSON.parse(out) });
  assert.deepEqual(reply.structuredContent.formats, formatList());
  assert.ok(reply.structuredContent.formats.some((f) => f.id === 'markdown' && f.reads && f.writes));
});

test('MCP formats takes no arguments', async () => {
  const tool = TOOLS.find((t) => t.name === 'formats');
  assert.deepEqual(tool.inputSchema, { type: 'object', properties: {}, required: [], additionalProperties: false });
  await assert.rejects(callTool({}, 'formats', { reads: true }), (e) => e.code === ErrorCode.InvalidParams && /reads/.test(e.message));
});
