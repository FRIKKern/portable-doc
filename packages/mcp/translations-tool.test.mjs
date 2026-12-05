// SPDX-License-Identifier: Apache-2.0
// The translations tool: what portable-doc translations --json prints for the same docs written to a folder
// outside git, from the same function, with no git staleness. Synthetic docs in a throwaway temp folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-translations-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
process.env.GIT_CEILING_DIRECTORIES = tmp;

const h = (id, text) => ({ type: 'heading', level: 2, id, text });
const p = (text) => ({ type: 'paragraph', text });
const GUIDE = { title: 'Guide', blocks: [h('install', 'Install'), p('Run it.'), h('use', 'Use it'), p('Open it.')] };
const FAQ = { title: 'FAQ', blocks: [h('ask', 'Questions'), p('Ask away.')] };

async function cli(dir, ...args) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  const status = await main(['translations', dir, '--json', ...args], io);
  return { status, out: JSON.parse(out) };
}

function written(docs) {
  const dir = fs.mkdtempSync(path.join(tmp, 'f-'));
  for (const { name, doc } of docs) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  }
  return dir;
}

test('MCP translations gives what translations --json prints for the same docs, without staleness', async () => {
  const docs = [
    { name: 'guide.json', doc: GUIDE },
    { name: 'guide.nb.json', doc: { blocks: [h('install', 'Installer'), p('Kjør.')] } },
    { name: 'faq.json', doc: FAQ },
    { name: 'faq.de.json', doc: { blocks: [h('ask', 'Fragen'), p('Fragen Sie.')] } },
  ];
  const reply = await callTool({}, 'translations', { docs });
  assert.equal(reply.isError, undefined, reply.content?.[0]?.text);
  const run = await cli(written(docs));
  assert.equal(run.status, 0);
  assert.deepEqual(reply.structuredContent, run.out);
  assert.deepEqual(reply.structuredContent.problems.map((q) => [q.kind, q.lang, q.translation]), [
    ['missing', 'de', 'guide.de.json'],
    ['missing', 'nb', 'faq.nb.json'],
    ['incomplete', 'nb', 'guide.nb.json'],
  ]);
  assert.ok(reply.structuredContent.languages.every((l) => l.stale === 0));
});

test('MCP translations finds the en/ nb/ layout and takes another source language', async () => {
  const docs = [{ name: 'nb/guide.json', doc: GUIDE }, { name: 'en/guide.json', doc: { blocks: [h('install', 'Install'), p('Run it.')] } }, { name: 'nb/faq.json', doc: FAQ }];
  const reply = await callTool({}, 'translations', { docs, source: 'nb' });
  const run = await cli(written(docs), '--source', 'nb');
  assert.deepEqual(reply.structuredContent, run.out);
  assert.deepEqual(reply.structuredContent, {
    languages: [{ lang: 'en', done: 0, missing: 1, incomplete: 1, stale: 0 }],
    problems: [
      { kind: 'missing', lang: 'en', source: 'nb/faq.json', translation: 'en/faq.json' },
      { kind: 'incomplete', lang: 'en', source: 'nb/guide.json', translation: 'en/guide.json', lacks: ['Use it'], extra: [] },
    ],
  });
});

test('MCP translations refuses a bad source or doc list', async () => {
  const invalid = (e) => e.code === ErrorCode.InvalidParams;
  await assert.rejects(callTool({}, 'translations', { docs: [{ name: 'a.json', doc: GUIDE }], source: 'not a tag' }), invalid);
  await assert.rejects(callTool({}, 'translations', { docs: [{ name: '../a.json', doc: GUIDE }] }), invalid);
  await assert.rejects(callTool({}, 'translations', { docs: [] }), invalid);
});
