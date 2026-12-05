// SPDX-License-Identifier: Apache-2.0
// The which tool ranks the docs sent as portable-doc which --all --json ranks the same docs written as files,
// from the same function: the doc a title names first, a heading's #anchor, limit, and no match as [].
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

const heading = (level, text) => ({ type: 'heading', level, text });
const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', value: text }] });
const docs = [
  { name: 'api/limits.json', doc: { title: 'Rate limits', blocks: [heading(1, 'Rate limits'), para('Each key may call the API 100 times a minute.'), heading(2, 'Quotas'), para('A day holds 10,000 calls.')] } },
  { name: 'api/keys.json', doc: { title: 'API keys', blocks: [heading(1, 'API keys'), heading(2, 'Rate limits per key'), para('See the limits page.')] } },
  { name: 'guide.json', doc: { title: 'Harbour guide', meta: { aliases: ['Getting started'] }, blocks: [heading(1, 'Harbour guide'), para('Rate limits and quotas are named here in the body only.')] } },
];
const dir = path.join(tmp, 'docs');
fs.mkdirSync(path.join(dir, 'api'), { recursive: true });
for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));

/** portable-doc which <words> <dir> --all --json, each path made the name the tool was sent. */
async function cliRows(words) {
  let stdout = '';
  const io = { stdout: (x) => void (stdout += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  await main(['which', words, dir, '--all', '--json'], io);
  return JSON.parse(stdout).map(({ path: file, ...row }) => ({ name: path.relative(dir, file).split(path.sep).join('/'), ...row }));
}

const tool = async (args) => (await callTool({}, 'which', args)).structuredContent.matches;

test('"rate limits" gives the doc titled Rate limits first, with the score portable-doc which gives it', async () => {
  const matches = await tool({ docs, words: 'rate limits' });
  assert.deepEqual(matches[0], { name: 'api/limits.json', anchor: null, title: 'Rate limits', score: 3 });
  assert.deepEqual(matches, await cliRows('rate limits'));
  // api/keys.json by its heading; the guide, which says it only in its body, not at all.
  assert.deepEqual(matches.map((m) => [m.name, m.anchor]), [['api/limits.json', null], ['api/keys.json', 'rate-limits-per-key']]);
});

test('"quotas" gives the heading\'s anchor, as the command does', async () => {
  const matches = await tool({ docs, words: 'quotas' });
  assert.deepEqual(matches, [{ name: 'api/limits.json', anchor: 'quotas', title: 'Rate limits', score: 1 }]);
  assert.deepEqual(matches, await cliRows('quotas'));
});

test('an alias matches, limit 1 gives one match, and words no doc holds give []', async () => {
  assert.deepEqual(await tool({ docs, words: 'getting started' }), [{ name: 'guide.json', anchor: null, title: 'Harbour guide', score: 2 }]);
  assert.equal((await tool({ docs, words: 'rate limits', limit: 1 })).length, 1);
  assert.deepEqual(await tool({ docs, words: 'lighthouse keeper' }), []);
});

test('only common words, a bad limit, a name that is not a relative .json path and a name used twice are InvalidParams', async () => {
  for (const [args, words] of [
    [{ docs, words: 'the' }, /only common words/],
    [{ docs, words: 'quotas', limit: 51 }, /limit must be a whole number from 1 to 50/],
    [{ docs: [{ name: '../a.json', doc: docs[0].doc }], words: 'quotas' }, /not a relative \.json path/],
    [{ docs: [docs[0], docs[0]], words: 'quotas' }, /already the name/],
  ]) await assert.rejects(callTool({}, 'which', args), (e) => e.code === ErrorCode.InvalidParams && words.test(e.message));
});
