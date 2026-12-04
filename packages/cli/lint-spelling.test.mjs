import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { MAX_SUGGESTED, dictionaryWords, editsApart, spellingSet, suggestions } from './lint-spelling.js';

// Each test runs the CLI from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const COMMON = ['the', 'boats', 'receive', 'relieve', 'fuel', 'at', 'north', 'dock', 'and', 'see', 'tide', 'tables', 'run', 'to'];
const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const doc = () => ({
  blocks: [
    { type: 'paragraph', content: [text('The boats recieve fuel at the north dock, and portable-doc tables.')] },
    { type: 'paragraph', content: [text('Boats recieve the tide tables at https://example.com/recieve-tydes and see '), text('recieve --tydes', ['code'])] },
    { type: 'code', lang: 'sh', value: 'tydes --recieve' },
    { type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/tydes', children: [text('the tide tables')] }] },
  ],
});
const spelling = (blocks, options) => lint(blocks, String, options).filter((p) => p.rule === 'spelling');

test('one problem per unknown word, with its count and suggestions; code, addresses and lint.words left alone', () => {
  const problems = spelling(doc().blocks, { dictionary: spellingSet([COMMON], ['portable-doc']) });
  assert.deepEqual(problems, [{ rule: 'spelling', path: '/blocks/0', message: '"recieve" is in no dictionary, used 2 times; did you mean "receive", "relieve"?' }]);
});

test('without a dictionary the rule reports nothing', () => {
  assert.deepEqual(spelling(doc().blocks, {}), []);
  assert.deepEqual(spelling(doc().blocks, { dictionary: new Set() }), []);
});

test('a .dic file is read as its stems, a plain list one word per line; capitals, digits and known parts are left alone', () => {
  assert.deepEqual(dictionaryWords('﻿3\nharbour/S\nTide/MS\tpo:noun\n'), ['harbour', 'tide']);
  assert.deepEqual(dictionaryWords('# team words\nharbour\n\nTide\n'), ['harbour', 'tide']);
  const dictionary = spellingSet([['the', 'harbour', 'tide', 'is', 'well', 'known']]);
  const blocks = [{ type: 'paragraph', content: [text("The NATO harbour's tide is well-known, 24h, x harbr.")] }];
  assert.deepEqual(spelling(blocks, { dictionary }).map((p) => p.message), ['"harbr" is in no dictionary, used once; did you mean "harbour"?']);
});

test('suggestions are within two edits, a swap counting one, fewest first', () => {
  assert.equal(editsApart('recieve', 'receive'), 1);
  assert.equal(editsApart('tydes', 'tides'), 1);
  assert.equal(editsApart('harbr', 'harbour'), 2);
  assert.equal(editsApart('abc', 'xyzabc'), 3);
  assert.deepEqual(suggestions('recieve', new Set(['receive', 'relieve', 'deceive', 'receiver', 'rice'])), ['receive', 'relieve', 'receiver']);
  const many = Array.from({ length: MAX_SUGGESTED + 1 }, (_, i) => `zq${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}x`);
  const problems = spelling([{ type: 'paragraph', content: [text(many.join(' '))] }], { dictionary: new Set(['zqaa']) });
  assert.equal(problems.length, MAX_SUGGESTED + 1);
  assert.match(problems[0].message, /did you mean "zqaa"\?$/);
  assert.match(problems.at(-1).message, /add the word to lint\.words$/);
});

/** A temp git root holding doc.json, words.txt and a portable-doc.json with `lint`. */
function repo(lintConfig) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spelling-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  fs.writeFileSync(path.join(dir, 'words.txt'), `${COMMON.join('\n')}\n`);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: lintConfig }));
  return dir;
}

test('lint and check read lint.dictionaries and lint.words from portable-doc.json; without them spelling is off', async () => {
  const dir = repo({ dictionaries: ['words.txt'], words: ['portable-doc'] });
  const r = await call(dir, ['lint', 'doc.json', '--only', 'spelling']);
  assert.equal(r.status, 1, r.stderr);
  const message = '"recieve" is in no dictionary, used 2 times; did you mean "receive", "relieve"?';
  assert.equal(r.stdout, `doc.json: spelling at /blocks/0: ${message}\n`);
  const c = await call(dir, ['check', 'doc.json', '--json']);
  assert.equal(c.status, 1, c.stderr);
  assert.deepEqual(JSON.parse(c.stdout).map((p) => [p.check, p.rule, p.path, p.message]), [['lint', 'spelling', '/blocks/0', message]]);
  const off = await call(repo({}), ['lint', 'doc.json', '--only', 'spelling']);
  assert.equal(off.status, 0, off.stderr);
  const outside = await call(repo({ dictionaries: ['../words.txt'] }), ['lint', 'doc.json']);
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /lint\.dictionaries file \.\.\/words\.txt (?:is not under the repo|cannot be read)/);
});

test('MCP lint takes the dictionaries as word lists in config and matches the CLI', async () => {
  const config = { lint: { dictionaries: [COMMON], words: ['portable-doc'] } };
  const got = await callTool({}, 'lint', { doc: doc(), only: ['spelling'], config });
  const rated = spelling(doc().blocks, { dictionary: spellingSet([COMMON], ['portable-doc']) }).map((p) => ({ ...p, severity: 'warning', uri: `portable-doc://rules/${p.rule}` }));
  assert.deepEqual(got.structuredContent.problems, rated);
  assert.equal(got.structuredContent.problems.length, 1);
  await assert.rejects(callTool({}, 'lint', { doc: doc(), config: { lint: { dictionaries: ['words.txt'] } } }), /lint\.dictionaries" must be a list of word lists/);
  assert.deepEqual((await callTool({}, 'lint', { doc: doc(), only: ['spelling'] })).structuredContent.problems, []);
});
