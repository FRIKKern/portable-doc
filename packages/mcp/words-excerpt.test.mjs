// The words and excerpt tools give what portable-doc words --json and excerpt --json print for the same doc.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const text = (value) => ({ type: 'text', value });
// A misspelled word in a nested list's item, code words in a code block, two top-level sections.
const doc = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', text: 'Run the installer, then open a terminal and type the command to start the harbour tour today.' },
    { type: 'list', items: [[text('Pack the bags')], { content: [text('Sail out')], children: [{ type: 'list', items: [[text('You will recieve a map')]] }] }] },
    { type: 'code', code: 'npm install widgetz' },
    { type: 'heading', level: 2, text: 'Configure' },
    { type: 'paragraph', text: 'Set the theme and the output folder in the config file before the first build of the site begins.' },
  ],
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-words-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const file = path.join(dir, 'guide.json');
fs.writeFileSync(file, JSON.stringify(doc));

async function cli(args) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  await main([...args, file, '--json'], io);
  return JSON.parse(out);
}

const cliWords = async (extra = []) => (await cli(['words', ...extra])).map((r) => ({ word: r.word, count: r.count, path: r.places[0].path }));
const cliExcerpt = async (extra = []) => (await cli(['excerpt', ...extra]))[0].excerpt;
const call = async (name, args) => {
  const reply = await callTool({}, name, args);
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  return reply.structuredContent;
};

test('words and excerpt come after search, local, read-only and idempotent, and take a doc', () => {
  const at = TOOLS.findIndex((t) => t.name === 'search');
  assert.deepEqual(TOOLS.slice(at + 1, at + 3).map((t) => t.name), ['words', 'excerpt']);
  for (const tool of TOOLS.slice(at + 1, at + 3)) {
    assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
    assert.deepEqual(tool.inputSchema.required, ['doc']);
  }
});

test('a misspelled word in a nested list item comes once with the pointer of its list; code words are left out', async () => {
  const { words } = await call('words', { doc });
  assert.deepEqual(words.find((r) => r.word === 'recieve'), { word: 'recieve', count: 1, path: '/blocks/2/items/1/children/0' });
  assert.ok(!words.some((r) => r.word === 'widgetz' || r.word === 'npm'), 'code words are skipped by default');
  assert.equal(words.find((r) => r.word === 'the').path, '/blocks/1');
  assert.deepEqual(words, await cliWords(['--skip-type', 'code,code-tabs,terminal']));
  assert.ok(!('more' in (await call('words', { doc }))));
});

test('skip_types [] keeps code words, as words with no --skip-type lists them', async () => {
  const { words } = await call('words', { doc, skip_types: [] });
  assert.deepEqual(words.find((r) => r.word === 'widgetz'), { word: 'widgetz', count: 1, path: '/blocks/3' });
  assert.deepEqual(words, await cliWords());
  const code = await call('words', { doc, skip_types: ['code'] });
  assert.ok(!code.words.some((r) => r.word === 'widgetz'));
});

test('known leaves its words out, case not counting, as --not-in does; min hides the rare ones', async () => {
  const { words } = await call('words', { doc, known: ['The', 'harbour', 'RECIEVE'] });
  for (const w of ['the', 'harbour', 'recieve']) assert.ok(!words.some((r) => r.word === w), w);
  assert.ok(words.some((r) => r.word === 'tour'));
  const common = await call('words', { doc, min: 2 });
  assert.ok(common.words.length > 0 && common.words.every((r) => r.count >= 2));
  assert.deepEqual(common.words, await cliWords(['--skip-type', 'code,code-tabs,terminal', '--min', '2']));
});

test('an unknown type or a bad min is InvalidParams naming it', async () => {
  await assert.rejects(callTool({}, 'words', { doc, skip_types: ['cod'] }), invalid(/skip_types\[0\]: unknown block type "cod"; did you mean "code"\?/));
  await assert.rejects(callTool({}, 'words', { doc, skip_types: 'code' }), invalid(/skip_types must be an array/));
  for (const min of [0, 1.5, '2']) await assert.rejects(callTool({}, 'words', { doc, min }), invalid(/min must be a whole number from 1/));
  await assert.rejects(callTool({}, 'words', { doc, known: [3] }), invalid(/known\[0\] must be a word/));
  await assert.rejects(callTool({}, 'words', { doc: 'nope' }), invalid(/doc must be an object with a blocks array/));
});

test('excerpt with words 12, with section #install and with no option equals portable-doc excerpt --json', async () => {
  const twelve = await call('excerpt', { doc, words: 12 });
  assert.equal(twelve.excerpt, await cliExcerpt(['--words', '12']));
  assert.ok(twelve.excerpt.endsWith('…'));
  const install = await call('excerpt', { doc, section: '#install' });
  assert.equal(install.excerpt, await cliExcerpt(['--section', '#install']));
  assert.match(install.excerpt, /^Run the installer/);
  assert.ok(!install.excerpt.includes('theme'), 'the next section is left out');
  assert.equal((await call('excerpt', { doc, section: 'install' })).excerpt, install.excerpt);
  assert.equal((await call('excerpt', { doc })).excerpt, await cliExcerpt());
  assert.equal((await call('excerpt', { doc, chars: 30 })).excerpt, await cliExcerpt(['--chars', '30']));
  assert.equal((await call('excerpt', { doc, words: 50, chars: 30 })).excerpt, await cliExcerpt(['--words', '50', '--chars', '30']));
  assert.deepEqual(await call('excerpt', { doc: [] }), { excerpt: '' });
});

test('a bad length or a missing section is InvalidParams naming it', async () => {
  await assert.rejects(callTool({}, 'excerpt', { doc, words: 0 }), invalid(/words must be a whole number from 1 to 500/));
  await assert.rejects(callTool({}, 'excerpt', { doc, chars: 5 }), invalid(/chars must be a whole number from 20 to 1000/));
  await assert.rejects(callTool({}, 'excerpt', { doc, words: '12' }), invalid(/words must be a whole number/));
  await assert.rejects(callTool({}, 'excerpt', { doc, section: 'instal' }), invalid(/no section "instal", did you mean "install"\?; sections: .*"configure"/));
});
