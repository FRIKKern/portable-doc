// MCP links suggest: the list portable-doc links --suggest --json prints, from the same function.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const DOCS = [
  { name: 'api.json', doc: { title: 'API reference', blocks: [{ type: 'heading', level: 2, content: [t('Rate limits')] }, { type: 'heading', level: 2, content: [t('errors')] }] } },
  { name: 'guide.json', doc: { title: 'Guide', blocks: [para(t('See the Rate limits section.')), para(t('Rate limits', [{ type: 'link', href: 'https://example.com/limits' }]), t(' and the errors'))] } },
  { name: 'ref/notes.json', doc: { blocks: [para(t('use rate limits', ['code']), t(', as the Guide and the API reference say'))] } },
];

test('links suggest gives the list links --suggest --json prints for the same docs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-links-suggest-'));
  fs.mkdirSync(path.join(dir, 'ref'));
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  let out = '';
  const io = { stdout: (s) => void (out += s), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['links', '--suggest', '--json', dir], io), 0);
  const cli = JSON.parse(out).map((r) => ({ ...r, file: path.relative(dir, r.file).split(path.sep).join('/') }));
  const { suggestions } = (await callTool({}, 'links', { docs: DOCS, suggest: true })).structuredContent;
  assert.deepEqual(suggestions, cli);
  assert.deepEqual(suggestions, [
    { file: 'guide.json', path: '/blocks/0', words: 'Rate limits', target: './api.json#rate-limits' },
    { file: 'ref/notes.json', path: '/blocks/0', words: 'Guide', target: '../guide.json' },
    { file: 'ref/notes.json', path: '/blocks/0', words: 'API reference', target: '../api.json' },
  ]);
  fs.rmSync(dir, { recursive: true });
});

test('links suggest with a lone doc gives none, and is refused beside check', async () => {
  assert.deepEqual((await callTool({}, 'links', { doc: DOCS[1].doc, suggest: true })).structuredContent, { suggestions: [] });
  await assert.rejects(callTool({}, 'links', { docs: DOCS, suggest: true, check: true }), (e) => e.code === ErrorCode.InvalidParams && /suggest and check/.test(e.message));
});
