// SPDX-License-Identifier: Apache-2.0
// The accessibility tool scores each doc sent, the same JSON portable-doc accessibility --json prints for a
// folder holding them under their names. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const t = (value) => ({ type: 'text', value });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const DOCS = [
  { name: 'tides.json', doc: { meta: { lang: 'en' }, blocks: [h(1, 'Tides'), { type: 'image', src: './chart.png', alt: 'A tide chart' }] } },
  { name: 'pier.json', doc: { blocks: [h(1, 'Pier'), h(3, 'Moorings'), { type: 'image', src: './a.png' }, { type: 'image', src: './b.png' }] } },
  { name: 'fuel.json', doc: { meta: { lang: 'nb-NO' }, blocks: [h(2, 'Fuel')] } },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'accessibility-tool-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('accessibility gives the JSON portable-doc accessibility --json prints for the same docs', async () => {
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  let out = '';
  const io = { stdout: (x) => void (out += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['accessibility', dir, '--json'], io), 0);
  const cli = JSON.parse(out).map((r) => ({ ...r, doc: path.basename(r.doc) }));
  const reply = await callTool({}, 'accessibility', { docs: DOCS });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, { accessibility: cli });
  assert.deepEqual(cli.map((r) => [r.doc, r.score]), [['pier.json', 65], ['fuel.json', 92], ['tides.json', 100]]);
});

test('accessibility refuses a name used twice and a bad entry', async () => {
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(callTool({}, 'accessibility', { docs: [DOCS[0], DOCS[0]] }), invalid(/already the name/));
  await assert.rejects(callTool({}, 'accessibility', { docs: [{ name: '../x.json', doc: DOCS[0].doc }] }), invalid(/relative file name/));
  await assert.rejects(callTool({}, 'accessibility', { docs: [] }), invalid(/docs must be/));
});
