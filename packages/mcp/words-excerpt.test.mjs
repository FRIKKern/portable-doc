// The words tool lists a doc's words with the pointer of their first block; the excerpt tool gives the line portable-doc excerpt prints.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-words-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const text = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', text: value });
const DOC = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour guide' },
    para('The harbour opens at dawn and the boats leave early for the outer islands.'),
    { type: 'list', items: [[text('Bring a coat')], { content: [text('Check the tide')], children: [{ type: 'list', items: [[text('Recieve the permit')]] }] }] },
    { type: 'code', language: 'sh', value: 'npm install harbourctl' },
    { type: 'heading', level: 2, text: 'Install' },
    para('Install the app, then sign in with your harbour pass and pick a berth for tonight before the evening tide turns.'),
  ],
};

const words = async (args) => {
  const reply = await callTool({}, 'words', { doc: DOC, ...args });
  assert.ok(!reply.isError, reply.content[0].text);
  return reply.structuredContent;
};
const row = (rows, word) => rows.find((r) => r.word === word);

test('words and excerpt are listed tools', () => {
  for (const name of ['words', 'excerpt']) assert.ok(TOOLS.some((t) => t.name === name), name);
});

test('words gives a misspelling in a nested list item with count 1 and that list\'s pointer', async () => {
  const got = await words({});
  assert.equal(got.more, 0);
  assert.deepEqual(row(got.words, 'recieve'), { word: 'recieve', count: 1, path: '/blocks/2/items/1/children/0' });
  assert.deepEqual(row(got.words, 'harbour'), { word: 'harbour', count: 3, path: '/blocks/0' });
  assert.ok(got.words.every((r) => Object.keys(r).join() === 'word,count,path'));
  for (let i = 1; i < got.words.length; i++) assert.ok(got.words[i - 1].count >= got.words[i].count, 'most frequent first');
});

test('words leaves out code by default, keeps it with skip_types [], and leaves out known words and rare ones', async () => {
  assert.equal(row((await words({})).words, 'harbourctl'), undefined, 'code is skipped by default');
  assert.deepEqual(row((await words({ skip_types: [] })).words, 'harbourctl'), { word: 'harbourctl', count: 1, path: '/blocks/3' });
  const known = (await words({ known: ['HARBOUR', 'tide'] })).words;
  assert.equal(row(known, 'harbour'), undefined);
  assert.equal(row(known, 'tide'), undefined);
  assert.ok(row(known, 'recieve'));
  const common = (await words({ min: 2 })).words;
  assert.equal(row(common, 'recieve'), undefined);
  assert.ok(common.every((r) => r.count >= 2));
});

test('words: an unknown type, a bad min or a bad known is InvalidParams naming it', async () => {
  await assert.rejects(callTool({}, 'words', { doc: DOC, skip_types: ['cod'] }), invalid(/unknown block type "cod".*code/));
  await assert.rejects(callTool({}, 'words', { doc: DOC, min: 0 }), invalid(/min must be a whole number from 1, not 0/));
  await assert.rejects(callTool({}, 'words', { doc: DOC, min: 1.5 }), invalid(/min .* not 1\.5/));
  await assert.rejects(callTool({}, 'words', { doc: DOC, known: 'harbour' }), invalid(/known must be a list of strings/));
});

test('excerpt with words 12, and with section #install, equals portable-doc excerpt --json on the same doc', async () => {
  const file = path.join(tmp, 'guide.json');
  fs.writeFileSync(file, JSON.stringify(DOC));
  for (const [flags, args] of [
    [['--words', '12'], { words: 12 }],
    [['--section', '#install'], { section: '#install' }],
    [['--chars', '40'], { chars: 40 }],
    [[], {}],
  ]) {
    const out = await cli(['excerpt', file, ...flags, '--json']);
    assert.equal(out.status, 0, out.stderr);
    const [{ excerpt }] = JSON.parse(out.stdout);
    const reply = await callTool({}, 'excerpt', { doc: DOC, ...args });
    assert.ok(!reply.isError, reply.content[0].text);
    assert.deepEqual(reply.structuredContent, { excerpt }, flags.join(' '));
  }
  assert.equal((await callTool({}, 'excerpt', { doc: DOC, words: 12 })).structuredContent.excerpt.split(' ').length, 12);
});

test('excerpt: a length out of range or a section the doc has not is InvalidParams naming it', async () => {
  await assert.rejects(callTool({}, 'excerpt', { doc: DOC, words: 0 }), invalid(/words must be a whole number from 1 to 500, not 0/));
  await assert.rejects(callTool({}, 'excerpt', { doc: DOC, chars: '60' }), invalid(/chars must be a whole number from 20 to 1000, not "60"/));
  await assert.rejects(callTool({}, 'excerpt', { doc: DOC, section: 'instal' }), invalid(/no section "instal", did you mean "install"\?/));
});
