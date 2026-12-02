// The words and excerpt tools give what portable-doc words --json and portable-doc excerpt --json give for the same doc.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const para = (text) => ({ type: 'paragraph', text });
// A misspelling in a list nested in a list item, a code block's words, and an install section.
const doc = {
  blocks: [
    { type: 'heading', level: 1, text: 'Getting started' },
    { type: 'list', items: ['Fruit and bread', { text: 'Parcels', children: [{ type: 'list', items: ['We recieve the parcels'] }] }] },
    { type: 'code', code: 'npm install widgetron' },
    { type: 'heading', level: 2, text: 'Install' },
    para('Open a terminal, then run the installer and follow each of the steps it shows until the end.'),
  ],
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-words-excerpt-'));
const file = path.join(tmp, 'guide.json');
fs.writeFileSync(file, JSON.stringify(doc));
const call = async (name, args) => (await callTool({}, name, { doc, ...args })).structuredContent;
const cliJson = async (args) => {
  const r = await cli(args);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test('words and excerpt are listed after graph', () => {
  const at = TOOLS.findIndex((t) => t.name === 'graph');
  assert.deepEqual([TOOLS[at + 1]?.name, TOOLS[at + 2]?.name], ['words', 'excerpt']);
});

test('words gives a nested misspelling with its count and its block pointer, code left out', async () => {
  const { words, more } = await call('words', {});
  assert.equal(more, undefined);
  assert.deepEqual(words.find((r) => r.word === 'recieve'), { word: 'recieve', count: 1, path: '/blocks/1/items/1/children/0' });
  for (const w of ['npm', 'widgetron']) assert.ok(!words.some((r) => r.word === w), `${w} is code, left out by default`);
  const shown = (await cliJson(['words', '--json', file, '--skip-type', 'code,code-tabs,terminal'])).map((r) => ({ word: r.word, count: r.count, path: r.places[0].path }));
  assert.deepEqual(words, shown);
});

test('words: skip_types [] keeps code, known and min leave words out', async () => {
  const all = (await call('words', { skip_types: [] })).words;
  assert.deepEqual(all.find((r) => r.word === 'widgetron'), { word: 'widgetron', count: 1, path: '/blocks/2' });
  const known = (await call('words', { known: ['Getting', 'STARTED', 'recieve'] })).words.map((r) => r.word);
  for (const w of ['getting', 'started', 'recieve']) assert.ok(!known.includes(w), `${w} is known`);
  assert.ok(known.includes('parcels'));
  const often = (await call('words', { min: 2 })).words;
  assert.ok(often.length > 0 && often.every((r) => r.count >= 2));
  assert.deepEqual(often, (await call('words', {})).words.filter((r) => r.count >= 2));
});

test('words keeps 2000 rows and counts the rest in more', async () => {
  const big = { blocks: [para(Array.from({ length: 2101 }, (_, i) => `w${i}`).join(' '))] };
  const { words, more } = (await callTool({}, 'words', { doc: big })).structuredContent;
  assert.equal(words.length, 2000);
  assert.equal(more, 101);
});

test('words: an unknown type or a bad min is InvalidParams naming it', async () => {
  await assert.rejects(call('words', { skip_types: ['code', 'cod'] }), invalid(/skip_types\[1\]: unknown block type "cod"; did you mean "code"\?/));
  await assert.rejects(call('words', { min: 0 }), invalid(/min must be a whole number from 1/));
  await assert.rejects(call('words', { min: 1.5 }), invalid(/min/));
  await assert.rejects(call('words', { known: 'recieve' }), invalid(/known must be an array/));
});

test('excerpt equals portable-doc excerpt --json: default, words 12 and section #install', async () => {
  for (const [args, flags] of [
    [{}, []],
    [{ words: 12 }, ['--words', '12']],
    [{ section: '#install' }, ['--section', '#install']],
    [{ chars: 40 }, ['--chars', '40']],
  ]) {
    const [row] = await cliJson(['excerpt', '--json', file, ...flags]);
    assert.deepEqual(await call('excerpt', args), { excerpt: row.excerpt }, JSON.stringify(args));
  }
  const twelve = (await call('excerpt', { words: 12 })).excerpt;
  assert.ok(twelve.endsWith('…') && !twelve.includes('widgetron'));
  assert.ok((await call('excerpt', { section: 'install' })).excerpt.startsWith('Open a terminal'));
});

test('excerpt: a length out of range or a missing section is InvalidParams naming it', async () => {
  await assert.rejects(call('excerpt', { words: 0 }), invalid(/words must be a whole number from 1 to 500, not 0/));
  await assert.rejects(call('excerpt', { chars: 5 }), invalid(/chars must be a whole number from 20 to 1000, not 5/));
  await assert.rejects(call('excerpt', { section: 'instal' }), invalid(/no section "instal", did you mean "install"\?/));
});

test.after(() => fs.rmSync(tmp, { recursive: true }));
