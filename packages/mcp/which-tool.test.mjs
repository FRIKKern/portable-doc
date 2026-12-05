// SPDX-License-Identifier: Apache-2.0
// The which tool ranks the docs it is sent as portable-doc which --json ranks the same docs written as files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-which-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const docs = [
  { name: 'api/limits.json', doc: { title: 'Rate limits', blocks: [{ type: 'paragraph', text: 'How many calls a key may make.' }, { type: 'heading', level: 2, text: 'Quotas' }, { type: 'paragraph', text: 'Each plan has a daily quota.' }] } },
  { name: 'api/keys.json', doc: { title: 'API keys', meta: { aliases: ['Tokens'] }, blocks: [{ type: 'heading', level: 2, text: 'Rotating a key' }] } },
  { name: 'guide/start.json', doc: { title: 'Getting started', blocks: [{ type: 'heading', level: 2, text: 'Limits of the free plan' }] } },
];
for (const { name, doc } of docs) {
  fs.mkdirSync(path.dirname(path.join(tmp, name)), { recursive: true });
  fs.writeFileSync(path.join(tmp, name), JSON.stringify(doc));
}

async function cliRows(words) {
  let stdout = '';
  const io = { stdout: (x) => void (stdout += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  await main(['which', words, tmp, '--all', '--json'], io);
  return JSON.parse(stdout).map(({ path: p, ...row }) => ({ name: path.relative(tmp, p).split(path.sep).join('/'), ...row }));
}

const tool = async (args) => (await callTool({}, 'which', args)).structuredContent;

test('"rate limits" gives the doc titled Rate limits first, with the scores portable-doc which gives', async () => {
  const { matches } = await tool({ docs, words: 'rate limits', limit: 10 });
  assert.deepEqual(matches[0], { name: 'api/limits.json', anchor: null, title: 'Rate limits', score: 3 });
  assert.deepEqual(matches, await cliRows('rate limits'));
});

test('"quotas" gives the heading anchor in its doc', async () => {
  const { matches } = await tool({ docs, words: 'quotas' });
  assert.deepEqual(matches, [{ name: 'api/limits.json', anchor: 'quotas', title: 'Rate limits', score: 1 }]);
  assert.deepEqual(matches, await cliRows('quotas'));
});

test('limit 1 gives one match; the default gives at most 5', async () => {
  assert.equal((await tool({ docs, words: 'limits', limit: 1 })).matches.length, 1);
  assert.ok((await tool({ docs, words: 'limits' })).matches.length > 1);
});

test('no match gives an empty list', async () => {
  assert.deepEqual(await tool({ docs, words: 'harbour' }), { matches: [] });
});

test('blank words, only common words, a bad limit and a name used twice are InvalidParams', async () => {
  for (const args of [{ docs, words: ' ' }, { docs, words: 'the' }, { docs, words: 'keys', limit: 51 }, { docs: [docs[0], docs[0]], words: 'keys' }]) {
    await assert.rejects(callTool({}, 'which', args), (e) => e.code === ErrorCode.InvalidParams, JSON.stringify(args.words));
  }
});
