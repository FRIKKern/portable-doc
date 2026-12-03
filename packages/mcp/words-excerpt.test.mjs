import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';
import { MAX_WORDS } from './tools/words.js';

const para = (text) => ({ type: 'paragraph', text });
const doc = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour guide' },
    para('Book a berth before you sail into the harbour.'),
    { type: 'code', language: 'sh', value: 'npm install harbourctl' },
    { type: 'heading', level: 2, id: 'install', text: 'Install' },
    { type: 'list', items: [{ text: 'Pack the boat', children: [{ type: 'list', items: ['Recieve the keys'] }] }, 'Check the tide tables'] },
    para('Then open a terminal and run the tool to see the berths free for tonight and tomorrow.'),
  ],
};

const call = (name, args) => callTool({}, name, args).then((r) => r.structuredContent);
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

/** What the CLI prints for `args` with the doc on stdin. */
async function cli(args, input = doc) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => JSON.stringify(input), stdinIsTTY: false };
  assert.equal(await main([...args, '-', '--json'], io), 0);
  return JSON.parse(out);
}

test('words and excerpt are listed, local, read-only and idempotent; words takes doc or docs, excerpt doc', () => {
  for (const name of ['words', 'excerpt']) {
    const tool = TOOLS.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
    assert.deepEqual(tool.inputSchema.required, name === 'words' ? [] : ['doc']);
  }
  assert.ok(Object.hasOwn(TOOLS.find((t) => t.name === 'words').inputSchema.properties, 'docs'));
});

test('words gives each word with its count and the pointer of its first block, code left out by default', async () => {
  const { words, more } = await call('words', { doc });
  assert.equal(more, undefined);
  assert.deepEqual(words.find((w) => w.word === 'recieve'), { word: 'recieve', count: 1, path: '/blocks/4/items/0/children/0' });
  assert.deepEqual(words.find((w) => w.word === 'harbour'), { word: 'harbour', count: 2, path: '/blocks/0' });
  assert.ok(!words.some((w) => w.word === 'npm' || w.word === 'harbourctl'), 'code words are left out');
  const rows = (await cli(['words', '--skip-type', 'code,code-tabs,terminal'])).map((r) => ({ word: r.word, count: r.count, path: r.places[0].path }));
  assert.deepEqual(words, rows, 'the same list as portable-doc words --json');

  const all = (await call('words', { doc, skip_types: [] })).words;
  assert.ok(all.some((w) => w.word === 'harbourctl'), 'skip_types [] keeps code');
  assert.ok(!(await call('words', { doc, skip_types: ['list'] })).words.some((w) => w.word === 'recieve'), 'a skipped list hides its nested list too');
});

test('words leaves known words out and hides rare ones with min', async () => {
  const { words } = await call('words', { doc, known: ['The', ' tide ', 'Harbour'] });
  for (const w of ['the', 'tide', 'harbour']) assert.ok(!words.some((r) => r.word === w), w);
  assert.ok(words.some((r) => r.word === 'recieve'));
  const often = (await call('words', { doc, min: 2 })).words;
  assert.ok(often.length && often.every((r) => r.count >= 2));
});

test('words counts the rows past its limit in more', async () => {
  const many = { blocks: [para(Array.from({ length: MAX_WORDS + 5 }, (_, i) => `w${i}`).join(' '))] };
  const { words, more } = await call('words', { doc: many });
  assert.equal(words.length, MAX_WORDS);
  assert.equal(more, 5);
});

test('words refuses an unknown type, a bad min and a known that is not words', async () => {
  await assert.rejects(call('words', { doc, skip_types: ['cod'] }), invalid(/unknown block type "cod", did you mean code/));
  for (const min of [0, 1.5, '2', -1]) await assert.rejects(call('words', { doc, min }), invalid(/min must be a whole number from 1/));
  await assert.rejects(call('words', { doc, known: 'harbour' }), invalid(/known must be a list of words/));
  await assert.rejects(call('words', { doc, skip_types: 'code' }), invalid(/skip_types must be a list/));
});

test('excerpt gives the line portable-doc excerpt --json writes', async () => {
  for (const [args, flags] of [
    [{}, []],
    [{ words: 12 }, ['--words', '12']],
    [{ section: '#install' }, ['--section', '#install']],
    [{ words: 12, section: 'install' }, ['--words', '12', '--section', 'install']],
    [{ chars: 40 }, ['--chars', '40']],
  ]) {
    const [row] = await cli(['excerpt', ...flags]);
    assert.deepEqual(await call('excerpt', { doc, ...args }), { excerpt: row.excerpt }, JSON.stringify(args));
  }
  assert.ok(!(await call('excerpt', { doc })).excerpt.includes('npm'), 'code is left out');
  assert.deepEqual(await call('excerpt', { doc: doc.blocks, words: 2 }), { excerpt: 'Harbour guide…' }, 'a blocks array is a doc');
  assert.deepEqual(await call('excerpt', { doc: [] }), { excerpt: '' });
});

test('excerpt refuses lengths out of range and a section the doc has not', async () => {
  for (const words of [0, 501, 2.5, '12', null]) await assert.rejects(call('excerpt', { doc, words }), invalid(/words must be a whole number from 1 to 500/));
  for (const chars of [19, 1001]) await assert.rejects(call('excerpt', { doc, chars }), invalid(/chars must be a whole number from 20 to 1000/));
  await assert.rejects(call('excerpt', { doc, section: 'instal' }), invalid(/no section "instal", did you mean "install"\?/));
  await assert.rejects(call('excerpt', { doc, section: 3 }), invalid(/section must be/));
});
