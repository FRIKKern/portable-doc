// SPDX-License-Identifier: Apache-2.0
// The cards tool gives the landing cards block portable-doc cards writes for the same docs written as files,
// from the same functions: three docs and a draft give three cards, the block validates, sort title orders them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-cards-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const heading = (level, text) => ({ type: 'heading', level, text });
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', value: text }] });
const docs = [
  { name: 'tides.json', doc: { title: 'Tides', meta: { order: 2, summary: 'When the water turns.' }, blocks: [heading(1, 'Tides'), para('High water comes twice a day.')] } },
  { name: 'berths.json', doc: { title: 'Berths', meta: { order: 1, image: 'img/berths.png' }, blocks: [heading(1, 'Berths'), para('Each boat ties up at its own berth on the north pier.')] } },
  { name: 'guide/fuel.json', doc: { title: 'Fuel', blocks: [heading(1, 'Fuel'), para('Fuel up at the south pier.')] } },
  { name: 'guide/index.json', doc: { title: 'Harbour guide', meta: { summary: 'All about the harbour.' }, blocks: [heading(1, 'Harbour guide')] } },
  { name: 'secret.json', doc: { title: 'Secret', meta: { draft: true }, blocks: [heading(1, 'Secret'), para('Not yet.')] } },
];

/** The cards block portable-doc cards writes for `docs` saved as files in a fresh folder. */
async function cliBlock(sort) {
  const dir = fs.mkdtempSync(path.join(tmp, 'docs-'));
  for (const { name, doc } of docs) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  }
  const io = { stdout: () => {}, stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(['cards', dir, ...(sort ? ['--sort', sort] : [])], io), 0);
  return JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).blocks.find((b) => b.type === 'cards');
}

const tool = async (args) => (await callTool({}, 'cards', args)).structuredContent.block;

test('three docs and a draft give three cards, equal to the block portable-doc cards writes, and it validates', async () => {
  const block = await tool({ docs });
  assert.deepEqual(block.items, [
    { title: 'Berths', text: 'Berths Each boat ties up at its own berth on the north pier.', href: './berths.json', image: './img/berths.png' },
    { title: 'Tides', text: 'When the water turns.', href: './tides.json' },
    { title: 'Harbour guide', text: 'All about the harbour.', href: './guide/index.json' },
  ]);
  assert.deepEqual(block, await cliBlock());
  assert.equal(validate({ blocks: [heading(1, 'Harbour'), block] }).ok, true);
});

test('sort title orders the cards by title, as cards --sort title does', async () => {
  const block = await tool({ docs, sort: 'title' });
  assert.deepEqual(block.items.map((c) => c.title), ['Berths', 'Harbour guide', 'Tides']);
  assert.deepEqual(block, await cliBlock('title'));
});

test('depth 2 lists the docs in a folder; a folder with no index.json gets a card with its name', async () => {
  assert.deepEqual((await tool({ docs, depth: 2, sort: 'title' })).items.map((c) => c.href), ['./berths.json', './guide/fuel.json', './guide/index.json', './tides.json']);
  const plain = docs.filter((d) => d.name !== 'guide/index.json');
  assert.deepEqual((await tool({ docs: plain })).items.at(-1), { title: 'guide', text: '', href: './guide/' });
});

test('a bad depth or sort, a name that is not a relative .json path and a name used twice are InvalidParams', async () => {
  for (const [args, words] of [
    [{ docs, depth: 11 }, /depth must be a whole number from 1 to 10/],
    [{ docs, sort: 'date' }, /sort takes title or order/],
    [{ docs: [{ name: '../a.json', doc: docs[0].doc }] }, /not a relative \.json path/],
    [{ docs: [docs[0], docs[0]] }, /already the name/],
  ]) await assert.rejects(callTool({}, 'cards', args), (e) => e.code === ErrorCode.InvalidParams && words.test(e.message));
});
