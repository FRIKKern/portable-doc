// SPDX-License-Identifier: Apache-2.0
// MCP words with top lists the words a doc, or a list of { name, doc }, uses most, with counts and shares
// equal to portable-doc words --top N --json on the same files; bigrams counts two-word phrases; a top
// outside 1 to 500, bigrams without top and known with top are InvalidParams. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const para = (text) => ({ type: 'paragraph', text });

const guide = {
  title: 'Rate limits',
  blocks: [
    { type: 'heading', level: 1, text: 'Rate limits' },
    para('Each rate limit applies per key. The rate limit resets every hour, and deploys wait for it.'),
    para('A deploy that hits the rate limit retries once.'),
    { type: 'code', language: 'sh', value: 'deployctl --rate limit limit limit' },
  ],
};
const docs = [
  { name: 'ops.json', doc: [para('Every deploy runs checks. A deploy waits for the rate limit.')] },
  { name: 'guide.json', doc: guide },
];

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-words-top-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const folder = path.join(tmp, 'notes');
fs.mkdirSync(folder);
for (const d of docs) fs.writeFileSync(path.join(folder, d.name), JSON.stringify(d.doc));
const file = path.join(folder, 'guide.json');

async function cli(args) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(['words', ...args, '--json'], io), 0);
  return JSON.parse(out);
}
const call = async (args) => {
  const reply = await callTool({}, 'words', args);
  assert.equal(reply.isError, undefined, reply.content[0].text);
  return reply.structuredContent;
};
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('top 10 on a doc gives the words, counts and shares words --top 10 prints', async () => {
  const reply = await call({ doc: guide, top: 10 });
  assert.deepEqual(Object.keys(reply), ['words']);
  assert.deepEqual(reply.words, await cli([file, '--top', '10']));
  const byWord = Object.fromEntries(reply.words.map((w) => [w.word, w]));
  assert.equal(byWord.rate.count, 4);
  assert.equal(byWord.limit.count, 4, 'the code block is left out, limits counts with limit');
  assert.equal(byWord.deployctl, undefined, 'code is left out');
  assert.equal(byWord.deploy.count, 2, 'deploys counts with deploy');
  assert.ok(byWord.rate.share > 0 && byWord.rate.share < 1);
  assert.equal(byWord.the, undefined, 'common words are left out');
  assert.equal((await call({ doc: guide, top: 1 })).words.length, 1);
});

test('bigrams gives the two-word phrases words --top --bigrams prints', async () => {
  const { words } = await call({ doc: guide, top: 10, bigrams: true });
  assert.deepEqual(words, await cli([file, '--top', '10', '--bigrams']));
  assert.deepEqual(words[0], { word: 'rate limit', count: 4, share: words[0].share });
});

test('a list of docs gives the totals words --top prints for a folder holding them', async () => {
  const { words } = await call({ docs, top: 500 });
  assert.deepEqual(words, await cli([folder, '--top', '500']));
  assert.equal(words.find((w) => w.word === 'deploy').count, 4);
  assert.deepEqual((await call({ docs, top: 5, bigrams: true, min: 2 })).words, await cli([folder, '--top', '5', '--bigrams', '--min', '2']));
});

test('top 0 or 501, bigrams without top and known with top are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'words', { doc: guide, top: 0 }), invalid(/top must be a whole number from 1 to 500/));
  await assert.rejects(callTool({}, 'words', { doc: guide, top: 501 }), invalid(/top must be a whole number from 1 to 500/));
  await assert.rejects(callTool({}, 'words', { doc: guide, top: 2.5 }), invalid(/top must be a whole number/));
  await assert.rejects(callTool({}, 'words', { doc: guide, bigrams: true }), invalid(/bigrams works only with top/));
  await assert.rejects(callTool({}, 'words', { doc: guide, top: 5, known: ['rate'] }), invalid(/known does not go with top/));
});
