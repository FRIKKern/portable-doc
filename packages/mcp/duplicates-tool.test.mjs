// SPDX-License-Identifier: Apache-2.0
// The duplicates tool groups the texts copied across the docs sent, the same JSON portable-doc duplicates --json
// prints for a folder holding them under their names. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const WARNING = 'Stop the harbour server before you back up the moorings database, and check that the backup opens before you start the upgrade.';
const DRIFTED = WARNING.replace('upgrade.', 'upgrade today.');
const p = (text) => ({ type: 'paragraph', text });
// Sent out of name order: the tool answers in the order a folder walk reads them.
const DOCS = [
  { name: 'tides.json', doc: { blocks: [p('Tides turn twice a day.'), p(DRIFTED)] } },
  { name: 'guide.json', doc: { blocks: [p(WARNING)] } },
  { name: 'notes.json', doc: { blocks: [{ type: 'callout', content: [{ type: 'text', value: WARNING }] }] } },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'duplicates-tool-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('duplicates gives the groups portable-doc duplicates --json prints for the same docs', async () => {
  fs.mkdirSync(path.join(tmp, '.git'));
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  for (const { name, doc } of DOCS) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  let out = '';
  const io = { stdout: (x) => void (out += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['duplicates', dir, '--json', '--min-words', '10', '--similarity', '0.8'], io), 0);
  const cli = JSON.parse(out).map((g) => ({ ...g, copies: g.copies.map((c) => ({ ...c, file: path.basename(c.file) })) }));
  const reply = await callTool({}, 'duplicates', { docs: DOCS, min_words: 10, similarity: 0.8 });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, { duplicates: cli });
  assert.deepEqual(cli, [{ similarity: 0.95, copies: [{ file: 'guide.json', path: '/blocks/0' }, { file: 'notes.json', path: '/blocks/0' }, { file: 'tides.json', path: '/blocks/1' }] }]);
});

test('duplicates refuses a name used twice and a similarity out of range', async () => {
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(callTool({}, 'duplicates', { docs: [DOCS[0], DOCS[0]] }), invalid(/already the name/));
  await assert.rejects(callTool({}, 'duplicates', { docs: DOCS, similarity: 0.4 }), invalid(/similarity must be/));
  await assert.rejects(callTool({}, 'duplicates', { docs: DOCS, min_words: 2 }), invalid(/min_words must be/));
});
