// The words tool lists a doc's words with their first block, and the excerpt tool gives portable-doc excerpt's line.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-words-excerpt-'));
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

const call = async (name, args) => {
  const reply = await callTool({}, name, args);
  assert.ok(!reply.isError, reply.content[0].text);
  return reply.structuredContent;
};

// A misspelling in a list nested in a list item, a code block, and an install section.
const doc = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour guide' },
    { type: 'paragraph', text: 'Pack water and snacks for the trip before you leave the harbour today, and check the tide table twice.' },
    { type: 'list', items: ['Water', { text: 'Snacks', children: [{ type: 'list', items: [{ text: 'Recieve the map' }] }] }] },
    { type: 'code', lang: 'sh', code: 'npm install harbourkit' },
    { type: 'heading', level: 2, id: 'install', text: 'Install' },
    { type: 'paragraph', text: 'Run the installer, then open the harbour app and sign in with your boat name to start.' },
  ],
};

test('words lists each word with its count and first block, code left out by default, known words left out', async () => {
  const { words } = await call('words', { doc });
  const row = (w, list = words) => list.find((r) => r.word === w);
  assert.deepEqual(row('recieve'), { word: 'recieve', count: 1, path: '/blocks/2/items/1/children/0' });
  assert.deepEqual(row('harbour'), { word: 'harbour', count: 3, path: '/blocks/0' });
  assert.equal(row('npm'), undefined, 'code is skipped by default');
  assert.equal(row('harbourkit'), undefined, 'code is skipped by default');

  const all = (await call('words', { doc, skip_types: [] })).words;
  assert.deepEqual(row('npm', all), { word: 'npm', count: 1, path: '/blocks/3' });

  const fromCli = await cliWords();
  assert.deepEqual(words, fromCli, 'the same rows as portable-doc words --json --skip-type code,terminal');

  const known = (await call('words', { doc, known: ['Recieve', 'HARBOUR'] })).words;
  assert.equal(row('recieve', known), undefined);
  assert.equal(row('harbour', known), undefined);
  assert.ok(row('water', known));

  const min = (await call('words', { doc, min: 3 })).words;
  assert.ok(min.length > 0 && min.every((r) => r.count >= 3), JSON.stringify(min));

  await assert.rejects(callTool({}, 'words', { doc, skip_types: ['cod'] }), invalid(/skip_types: unknown block type "cod".*code/));
  await assert.rejects(callTool({}, 'words', { doc, min: 0 }), invalid(/min must be a whole number from 1, got 0/));
  await assert.rejects(callTool({}, 'words', { doc, known: 'harbour' }), invalid(/known must be an array/));
});

async function cliWords() {
  const file = path.join(tmp, 'words.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const r = await cli(['words', '--json', '--skip-type', 'code,terminal', file]);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout).map((w) => ({ word: w.word, count: w.count, path: w.places[0].path }));
}

test('excerpt gives the line portable-doc excerpt --json writes, with words, chars and section', async () => {
  const file = path.join(tmp, 'excerpt.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const expected = async (...flags) => {
    const r = await cli(['excerpt', '--json', ...flags, file]);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout)[0].excerpt;
  };
  const twelve = await call('excerpt', { doc, words: 12 });
  assert.deepEqual(twelve, { excerpt: await expected('--words', '12') });
  assert.ok(twelve.excerpt.endsWith('…') && !twelve.excerpt.includes('npm'), twelve.excerpt);
  assert.deepEqual(await call('excerpt', { doc, section: '#install' }), { excerpt: await expected('--section', '#install') });
  assert.deepEqual(await call('excerpt', { doc }), { excerpt: await expected() });
  assert.deepEqual(await call('excerpt', { doc, chars: 40 }), { excerpt: await expected('--chars', '40') });

  await assert.rejects(callTool({}, 'excerpt', { doc, words: 0 }), invalid(/words must be a whole number from 1 to 500, got 0/));
  await assert.rejects(callTool({}, 'excerpt', { doc, chars: 5000 }), invalid(/chars must be a whole number from 20 to 1000, got 5000/));
  await assert.rejects(callTool({}, 'excerpt', { doc, section: 'instal' }), invalid(/no section "instal", did you mean "install"\?/));
});
