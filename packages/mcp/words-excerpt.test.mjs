// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

// A misspelled word in a nested list item, a code block, and an Install section.
const doc = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour guide' },
    { type: 'paragraph', text: 'Boats leave the harbour at dawn and return before the evening tide turns.' },
    { type: 'code', language: 'sh', value: 'npm add portabledoc' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'list', items: [{ text: 'Pack the bag', children: [{ type: 'list', items: ['Bring a recieve slip'] }] }] },
    { type: 'paragraph', text: 'Then sail out.' },
  ],
};
const NESTED = '/blocks/4/items/0/children/0';

/** What `portable-doc <args>` prints for `doc` piped to stdin, parsed. */
async function cli(args) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => JSON.stringify(doc), stdinIsTTY: false };
  assert.equal(await main(args, io), 0, args.join(' '));
  return JSON.parse(out);
}

const call = async (name, args) => {
  const reply = await callTool({}, name, args);
  assert.equal(reply.isError, undefined);
  return reply.structuredContent;
};

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('words and excerpt are listed, local and read-only, and take doc', () => {
  for (const name of ['words', 'excerpt']) {
    const tool = TOOLS.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
    assert.deepEqual(tool.inputSchema.required, ['doc']);
  }
});

test('words gives the misspelling with count 1 and its nested list pointer, code left out, as portable-doc words --json does', async () => {
  const { words, more } = await call('words', { doc });
  assert.equal(more, 0);
  assert.deepEqual(words.find((w) => w.word === 'recieve'), { word: 'recieve', count: 1, path: NESTED });
  assert.equal(words.find((w) => w.word === 'npm'), undefined, 'code is skipped by default');
  const rows = await cli(['words', '--json', '--skip-type', 'code,code-tabs,terminal']);
  assert.deepEqual(words, rows.map((r) => ({ word: r.word, count: r.count, path: r.places[0].path })));
});

test('words: skip_types [] keeps code, known leaves words out, min hides rare ones, a bare array starts at /', async () => {
  const all = (await call('words', { doc, skip_types: [] })).words;
  assert.deepEqual(all.find((w) => w.word === 'npm'), { word: 'npm', count: 1, path: '/blocks/2' });
  const known = (await call('words', { doc, known: ['RECIEVE', ' Harbour '] })).words;
  assert.equal(known.find((w) => w.word === 'recieve'), undefined);
  assert.equal(known.find((w) => w.word === 'harbour'), undefined);
  assert.ok(known.some((w) => w.word === 'dawn'));
  const common = (await call('words', { doc, min: 2 })).words;
  assert.ok(common.length > 0 && common.every((w) => w.count >= 2));
  const bare = (await call('words', { doc: doc.blocks })).words;
  assert.equal(bare.find((w) => w.word === 'recieve').path, NESTED.slice('/blocks'.length));
});

test('words: an unknown type, a bad known or a bad min is InvalidParams naming it', async () => {
  await assert.rejects(callTool({}, 'words', { doc, skip_types: ['cod'] }), invalid(/skip_types: unknown block type "cod"/));
  await assert.rejects(callTool({}, 'words', { doc, known: ['ok', 3] }), invalid(/known\[1\]/));
  await assert.rejects(callTool({}, 'words', { doc, min: 0 }), invalid(/min must be a whole number from 1, not 0/));
  await assert.rejects(callTool({}, 'words', { doc, min: 1.5 }), invalid(/min/));
});

test('excerpt equals portable-doc excerpt --json, with words 12 and with section #install', async () => {
  for (const [args, flags] of [
    [{}, []],
    [{ words: 12 }, ['--words', '12']],
    [{ section: '#install' }, ['--section', '#install']],
    [{ chars: 30 }, ['--chars', '30']],
  ]) {
    const [row] = await cli(['excerpt', '--json', ...flags]);
    assert.deepEqual(await call('excerpt', { doc, ...args }), { excerpt: row.excerpt }, flags.join(' '));
  }
  const { excerpt } = await call('excerpt', { doc, words: 12 });
  assert.ok(excerpt.endsWith('…') && !excerpt.includes('npm'));
});

test('excerpt: a length out of range or a section the doc has not is InvalidParams naming it', async () => {
  await assert.rejects(callTool({}, 'excerpt', { doc, words: 0 }), invalid(/words must be a whole number from 1 to 500, not 0/));
  await assert.rejects(callTool({}, 'excerpt', { doc, chars: 5 }), invalid(/chars must be a whole number from 20 to 1000, not 5/));
  await assert.rejects(callTool({}, 'excerpt', { doc, section: '#nope' }), invalid(/no section "#nope"/));
});
