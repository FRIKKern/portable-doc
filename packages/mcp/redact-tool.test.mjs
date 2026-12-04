// SPDX-License-Identifier: Apache-2.0
// The redact tool gives { doc, findings } from the function portable-doc redact runs, on a copy,
// with keep and allow as --keep and redact.allow. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { redact } from '../cli/redact-core.js';
import { callTool } from './tools.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const DOC = {
  title: 'Crew',
  blocks: [
    { type: 'paragraph', content: [t('Ask skipper@harbour.example or call +47 912 34 567.', ['em'])] },
    { type: 'code', code: 'token = "ghp_a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"' },
    { type: 'paragraph', content: [t('CI', [{ type: 'link', attrs: { href: 'https://build.internal/' } }]), { type: 'link', href: '#staff', children: [t(' staff')] }] },
    { id: 'staff', type: 'section', meta: { private: true }, blocks: [{ type: 'paragraph', text: 'Gate code 4411.' }] },
  ],
};

test('MCP redact matches portable-doc redact --json and the shared function, and leaves the doc sent as it was', async () => {
  const sent = structuredClone(DOC);
  const reply = await callTool({}, 'redact', { doc: sent });
  assert.equal(reply.isError, undefined, reply.content?.[0]?.text);
  assert.deepEqual(reply.structuredContent, redact(DOC));
  assert.deepEqual(sent, DOC);
  const { doc, findings } = reply.structuredContent;
  assert.deepEqual(findings.map((f) => `${f.path} ${f.kind}`), ['/blocks/0/content/0/value email', '/blocks/0/content/0/value phone', '/blocks/1/code secret', '/blocks/2/content/0/marks/0 host', '/blocks/2/content/1/href private', '/blocks/3 private']);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'code', 'paragraph']);
  assert.deepEqual(doc.blocks[2].content, [t('CI'), t(' staff')]);
  assert.ok(!JSON.stringify(findings).includes('ghp_'));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'redact-tool-'));
  fs.writeFileSync(path.join(dir, 'crew.json'), JSON.stringify(DOC));
  let out = '';
  const io = { stdout: (x) => void (out += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['redact', path.join(dir, 'crew.json'), '--json'], io), 0);
  assert.deepEqual(JSON.parse(out).map(({ file, ...f }) => f), findings);
});

test('keep and allow leave kinds and strings in; a kind it does not know is InvalidParams naming keep', async () => {
  const reply = await callTool({}, 'redact', { doc: DOC, keep: ['private', 'host'], allow: ['SKIPPER@harbour.example'] });
  assert.deepEqual(reply.structuredContent.findings.map((f) => f.kind), ['phone', 'secret']);
  assert.match(reply.structuredContent.doc.blocks[0].content[0].value, /^Ask skipper@harbour\.example or call \[redacted phone\]\.$/);
  await assert.rejects(callTool({}, 'redact', { doc: DOC, keep: ['names'] }), (e) => e.code === ErrorCode.InvalidParams && /keep/.test(e.message));
});
