// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', value: text }] });
// Three docs (one in a subfolder with an image beside it) and a draft.
const docs = [
  { name: 'tides.json', doc: { title: 'Tides', meta: { order: 2, summary: 'When the water turns.' }, blocks: [para('The tide turns twice a day.')] } },
  { name: 'moorings.json', doc: { title: 'Moorings', meta: { order: 1, image: 'img/buoy.png' }, blocks: [para('Tie up at the north pier and pay the harbour office.')] } },
  { name: 'guides/fuel.json', doc: { blocks: [{ type: 'heading', level: 1, text: 'Fuel dock' }, para('Diesel from six.')] } },
  { name: 'draft.json', doc: { title: 'Not yet', meta: { draft: true }, blocks: [para('Draft.')] } },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-cards-tool-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
/** The cards block portable-doc cards writes for `docs` saved as files, with `flags`. */
async function written(flags) {
  const dir = fs.mkdtempSync(path.join(tmp, 'site-'));
  for (const { name, doc } of docs) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  }
  const r = await cli(['cards', dir, ...flags]);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).blocks.find((b) => b.type === 'cards');
}

test('cards is listed, local, and needs docs', () => {
  const tool = TOOLS.find((t) => t.name === 'cards');
  assert.ok(tool, 'no cards tool');
  assert.deepEqual(tool.inputSchema.required, ['docs']);
  assert.equal(tool.annotations.openWorldHint, false);
});

test('three docs and a draft give the cards block portable-doc cards writes, and it validates', async () => {
  const reply = await callTool({}, 'cards', { docs });
  assert.equal(reply.isError, undefined, reply.content?.[0]?.text);
  const { block } = reply.structuredContent;
  assert.deepEqual(block, await written([]));
  assert.deepEqual(block.items.map((c) => [c.title, c.text, c.href]), [
    ['Moorings', 'Tie up at the north pier and pay the harbour office.', './moorings.json'],
    ['Tides', 'When the water turns.', './tides.json'],
    ['guides', '', './guides/'],
  ]);
  assert.equal(block.items[0].image, './img/buoy.png');
  assert.equal(block.meta.generated, true);
  const check = validate({ title: 'Harbour', blocks: [block] });
  assert.ok(check.ok, JSON.stringify(check.errors));
});

test('sort title and depth 2 match the command too', async () => {
  const { block } = (await callTool({}, 'cards', { docs, sort: 'title', depth: 2 })).structuredContent;
  assert.deepEqual(block, await written(['--sort', 'title', '--depth', '2']));
  assert.deepEqual(block.items.map((c) => [c.title, c.href]), [['Fuel dock', './guides/fuel.json'], ['Moorings', './moorings.json'], ['Tides', './tides.json']]);
});

test('a bad name, a duplicate, a bad depth or sort is InvalidParams', async () => {
  const one = docs[0];
  await assert.rejects(callTool({}, 'cards', { docs: [{ ...one, name: '../x.json' }] }), invalid(/docs\[0\]\.name "\.\.\/x\.json" is not a relative path/));
  await assert.rejects(callTool({}, 'cards', { docs: [{ ...one, name: 'notes.md' }] }), invalid(/is not a \.json path/));
  await assert.rejects(callTool({}, 'cards', { docs: [one, one] }), invalid(/docs\[1\]\.name "tides\.json" is a duplicate/));
  await assert.rejects(callTool({}, 'cards', { docs, depth: 0 }), invalid(/depth must be a whole number from 1 to 10/));
  await assert.rejects(callTool({}, 'cards', { docs, sort: 'date' }), invalid(/sort is order or title, not "date"/));
});
