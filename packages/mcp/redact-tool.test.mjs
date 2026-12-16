// SPDX-License-Identifier: Apache-2.0
// The redact tool gives the doc portable-doc redact -o writes and the findings its --json lists,
// without their file, from the same function. Synthetic doc and keys.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';
import { handler } from './tools/redact.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const DOC = {
  title: 'Harbour office',
  meta: { author: 'Ana <ana@harbour.example>' },
  blocks: [
    { type: 'paragraph', content: [t('Call (555) 123-4567 or see '), t('the staff notes', [{ type: 'link', href: '#staff' }]), t('.')] },
    { type: 'code', code: `TOKEN=${['ghp', '_', 'a1B2c3D4'.repeat(4), 'e5F6'].join('')}` },
    { type: 'image', src: 'http://10.0.0.5/chart.png', alt: 'Tide chart' },
    { id: 'staff', type: 'heading', level: 2, text: 'Staff', meta: { private: true } },
    { type: 'paragraph', text: 'The gate code.' },
    { type: 'heading', level: 2, text: 'Visitors' },
  ],
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'redact-tool-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('redact gives the doc portable-doc redact -o writes and the findings --json lists', async () => {
  fs.mkdirSync(path.join(tmp, '.git'));
  const file = path.join(tmp, 'office.json');
  const out = path.join(tmp, 'out.json');
  fs.writeFileSync(file, JSON.stringify(DOC));
  let stdout = '';
  const io = { stdout: (x) => void (stdout += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['redact', file, '-o', out, '--json'], io), 0);
  const cli = JSON.parse(stdout).map(({ file: _, ...row }) => row);
  const reply = await callTool({}, 'redact', { doc: DOC });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, { doc: JSON.parse(fs.readFileSync(out, 'utf8')), findings: cli });
  const { doc, findings } = reply.structuredContent;
  assert.deepEqual(findings.map((f) => f.kind), ['email', 'phone', 'secret', 'host', 'private', 'private']);
  assert.equal(doc.meta.author, 'Ana <[redacted email]>');
  assert.equal(doc.blocks[2].src, '[redacted host]');
  assert.deepEqual(doc.blocks.map((b) => b.text ?? b.type), ['paragraph', 'code', 'image', 'Visitors'], 'the private heading goes with the blocks under it');
  assert.ok(!JSON.stringify(reply).includes('ghp_'));
});

test('redact keeps a kind and an allowed string, and refuses an unknown kind', async () => {
  const kept = await callTool({}, 'redact', { doc: DOC, keep: ['private', 'secret', 'host'], allow: ['ana@harbour.example'] });
  assert.deepEqual(kept.structuredContent.findings.map((f) => f.kind), ['phone']);
  await assert.rejects(callTool({}, 'redact', { doc: DOC, keep: ['names'] }), (e) => e.code === ErrorCode.InvalidParams && /keep must be/.test(e.message));
});

// A doc whose block holds an email `levels` objects deep.
function deepDoc(levels) {
  let v = { note: 'write to ana@harbour.example' };
  for (let i = 0; i < levels; i++) v = { inner: v };
  return { blocks: [{ type: 'paragraph', text: 'Hello.', meta: v }] };
}

test('redact refuses a doc nested past MAX_VALUE_DEPTH, never passing its deep text on', async () => {
  await assert.rejects(callTool({}, 'redact', { doc: deepDoc(1001) }), (e) => e.code === ErrorCode.InvalidParams && /deeper than/.test(e.message) && !e.message.includes('ana@') && e.data?.code === 'too_deep');
  // The handler stays closed by itself, should the size check ever miss the depth.
  await assert.rejects(async () => handler({ doc: deepDoc(1001) }, {}), (e) => e.code === ErrorCode.InvalidParams && /deeper than/.test(e.message) && e.data?.code === 'too_deep');
  const ok = handler({ doc: deepDoc(990) }, {});
  assert.ok(!JSON.stringify(ok).includes('ana@harbour.example'));
});
