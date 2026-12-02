// The words and excerpt tools give what portable-doc words --json and excerpt --json print for the same doc.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';
import { MAX_ROWS } from './words.js';

async function cli(args, doc) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => JSON.stringify(doc), stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const call = async (name, args) => (await callTool({}, name, args)).structuredContent;

// A misspelling sits in a list nested in a list item; the code block holds words a spell check should not see.
const guide = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour guide' },
    { type: 'paragraph', text: 'The harbour opens at dawn. Boats leave the harbour early and come back late in the evening with fish for the market.' },
    { type: 'list', items: [{ text: 'Visit the pier', children: [{ type: 'list', items: ['Please recieve your ticket'] }] }] },
    { type: 'code', code: 'npm install zzpkg' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', text: 'Download the app, then open it and sign in with your harbour card to see the boats near you today.' },
  ],
};

test('words and excerpt come after split, local, read-only and idempotent', () => {
  const at = TOOLS.findIndex((t) => t.name === 'split');
  assert.deepEqual(TOOLS.slice(at + 1, at + 3).map((t) => t.name), ['words', 'excerpt']);
  for (const t of TOOLS.slice(at + 1, at + 3)) {
    assert.deepEqual(t.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false }, t.name);
    assert.equal(t.inputSchema.additionalProperties, false, t.name);
  }
});

test('words gives the misspelling in a nested list item with count 1 and its block pointer, code words left out by default', async () => {
  const { words, more } = await call('words', { doc: guide });
  assert.equal(more, undefined);
  assert.deepEqual(words.find((w) => w.word === 'recieve'), { word: 'recieve', count: 1, path: '/blocks/2/items/0/children/0' });
  assert.deepEqual(words.find((w) => w.word === 'harbour'), { word: 'harbour', count: 4, path: '/blocks/0' });
  for (const w of ['npm', 'zzpkg']) assert.ok(!words.some((r) => r.word === w), `${w} is code`);
  const cut = await cli(['words', '--json', '--skip-type', 'code,terminal'], guide);
  assert.equal(cut.status, 0, cut.stderr);
  assert.deepEqual(words, JSON.parse(cut.stdout).map((r) => ({ word: r.word, count: r.count, path: r.places[0].path })));
});

test('words with skip_types [] keeps code words; known and min leave words out', async () => {
  const all = (await call('words', { doc: guide, skip_types: [] })).words;
  assert.deepEqual(all.find((w) => w.word === 'zzpkg'), { word: 'zzpkg', count: 1, path: '/blocks/3' });
  const known = (await call('words', { doc: guide, known: ['Harbour', ' the '] })).words;
  for (const w of ['harbour', 'the']) assert.ok(!known.some((r) => r.word === w), `${w} is known`);
  assert.ok(known.some((r) => r.word === 'recieve'));
  const often = (await call('words', { doc: guide, min: 3 })).words;
  assert.deepEqual(often.map((w) => [w.word, w.count]), [['the', 7], ['harbour', 4]]);
});

test('words lists at most MAX_ROWS rows, more counting the rest', async () => {
  const text = Array.from({ length: MAX_ROWS + 5 }, (_, i) => `w${i}`).join(' ');
  const { words, more } = await call('words', { doc: [{ type: 'paragraph', text }] });
  assert.equal(words.length, MAX_ROWS);
  assert.equal(more, 5);
});

test('words refuses a bad min, an unknown type and known that is not a list, naming them', async () => {
  await assert.rejects(callTool({}, 'words', { doc: guide, min: 0 }), invalid(/min must be a whole number from 1/));
  await assert.rejects(callTool({}, 'words', { doc: guide, min: 1.5 }), invalid(/min must be a whole number from 1/));
  await assert.rejects(callTool({}, 'words', { doc: guide, skip_types: ['cod'] }), invalid(/skip_types: no block type "cod"; Did you mean "code"\?/));
  await assert.rejects(callTool({}, 'words', { doc: guide, skip_types: 'code' }), invalid(/skip_types must be a list of block types/));
  await assert.rejects(callTool({}, 'words', { doc: guide, known: 'harbour' }), invalid(/known must be a list of words/));
  await assert.rejects(callTool({}, 'words', { doc: 'x' }), invalid(/doc must be an object with a blocks array/));
});

test('excerpt equals portable-doc excerpt --json: the default, words 12, chars 60 and section #install', async () => {
  for (const [args, flags] of [
    [{}, []],
    [{ words: 12 }, ['--words', '12']],
    [{ chars: 60 }, ['--chars', '60']],
    [{ words: 12, chars: 40 }, ['--words', '12', '--chars', '40']],
    [{ section: '#install' }, ['--section', '#install']],
    [{ words: 5, section: 'install' }, ['--words', '5', '--section', 'install']],
  ]) {
    const printed = await cli(['excerpt', '--json', ...flags], guide);
    assert.equal(printed.status, 0, printed.stderr);
    assert.deepEqual(await call('excerpt', { doc: guide, ...args }), { excerpt: JSON.parse(printed.stdout)[0].excerpt }, flags.join(' '));
  }
  assert.ok(!(await call('excerpt', { doc: guide })).excerpt.includes('zzpkg'), 'code is left out');
  assert.equal((await call('excerpt', { doc: guide, words: 3 })).excerpt, 'Harbour guide The…');
  assert.deepEqual(await call('excerpt', { doc: [] }), { excerpt: '' });
});

test('excerpt refuses a length out of range and a section the doc has not, naming them', async () => {
  await assert.rejects(callTool({}, 'excerpt', { doc: guide, words: 0 }), invalid(/^words must be a whole number from 1 to 500$/));
  await assert.rejects(callTool({}, 'excerpt', { doc: guide, words: '12' }), invalid(/^words must be a whole number from 1 to 500$/));
  await assert.rejects(callTool({}, 'excerpt', { doc: guide, chars: 5 }), invalid(/^chars must be a whole number from 20 to 1000$/));
  await assert.rejects(callTool({}, 'excerpt', { doc: guide, section: 7 }), invalid(/^section must be a string$/));
  await assert.rejects(callTool({}, 'excerpt', { doc: guide, section: 'instal' }), invalid(/no section "instal", did you mean "install"\?; sections: /));
});
