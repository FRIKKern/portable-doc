// SPDX-License-Identifier: Apache-2.0
// lint's long-sentence and repeated-word rules: in the CLI, lint --fix, MCP lint and check --sarif.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

// A temp folder with a .git in it, so no portable-doc.json above it counts.
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-sentence-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(tmp);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const text = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
// The 40-word heading is heading-long's (lint-heading-long.test.mjs), so the calls that want a clean doc ignore it.
const long = { blocks: [{ type: 'heading', level: 1, content: [text(words(40))] }, para(text(`${words(40)}.`))] };
const doubled = { blocks: [para(text('Read the '), text('the', [{ type: 'bold' }]), text(' tide table first.'))] };

test('a 40-word sentence is flagged by default, not with --max-sentence-words 50, and a 40-word heading never', async () => {
  const r = await call(['lint', '--json'], JSON.stringify(long));
  assert.equal(r.status, 1, r.stderr);
  const got = JSON.parse(r.stdout).filter((p) => p.rule === 'long-sentence');
  assert.deepEqual(got.map((p) => p.path), ['/blocks/1']);
  assert.equal(got[0].message, 'the sentence "word0 word1 word2 word3 word4 word5…" has 40 words, more than 35; split it');

  const roomy = await call(['lint', '--max-sentence-words', '50', '--ignore', 'heading-long'], JSON.stringify(long));
  assert.equal(roomy.status, 0, roomy.stdout + roomy.stderr);
  const bad = await call(['lint', '--max-sentence-words', '5'], JSON.stringify(long));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--max-sentence-words takes a whole number from 10/);
});

test('sentences in code and tables are left out, and a config sets the limit', async () => {
  const blocks = [{ type: 'code', lang: 'txt', value: words(40) }, { type: 'table', rows: [['Tide', words(40)]] }];
  assert.deepEqual(lint(blocks).filter((p) => p.rule === 'long-sentence'), []);
  fs.writeFileSync(path.join(tmp, 'portable-doc.json'), JSON.stringify({ lint: { maxSentenceWords: 45 } }));
  try {
    assert.equal((await call(['lint', '--ignore', 'heading-long'], JSON.stringify(long))).status, 0);
  } finally {
    fs.rmSync(path.join(tmp, 'portable-doc.json'));
  }
});

test('"the the" across a bold boundary is flagged, and --fix takes the plain one out, keeping the bold', async () => {
  const r = await call(['lint', '--json'], JSON.stringify(doubled));
  assert.deepEqual(JSON.parse(r.stdout), [{ rule: 'repeated-word', path: '/blocks/0', message: '"the the" has the word twice in a row; remove one' }]);

  const fixed = await call(['lint', '--fix'], JSON.stringify(doubled));
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.deepEqual(JSON.parse(fixed.stdout).blocks[0].content, [text('Read '), text('the', [{ type: 'bold' }]), text(' tide table first.')]);
  assert.equal(fixed.stderr, '<stdin>: fixed repeated-word at /blocks/0: the the -> the\n');
});

test('repeated-word leaves numbers, meant pairs, words in code and the end of one word alone', () => {
  const blocks = [para(text('Dock 10 10 opens. He said that that boat leaves. Bathe the dog.')), para(text('the '), text('the', ['code']))];
  assert.deepEqual(lint(blocks).filter((p) => p.rule === 'repeated-word'), []);
  assert.deepEqual(lint([para(text('The the boat.'))]).map((p) => p.rule), ['repeated-word']);
});

test('MCP lint lists both rules, max_sentence_words sets the limit and fix: true takes the word out', async () => {
  const doc = { blocks: [...long.blocks, ...doubled.blocks] };
  const got = (await callTool({}, 'lint', { doc, ignore: ['heading-long'] })).structuredContent.problems;
  assert.deepEqual(got.map((p) => [p.rule, p.path]), [['long-sentence', '/blocks/1'], ['repeated-word', '/blocks/2']]);
  const roomy = (await callTool({}, 'lint', { doc, max_sentence_words: 50, ignore: ['heading-long'] })).structuredContent.problems;
  assert.deepEqual(roomy.map((p) => p.rule), ['repeated-word']);
  const fixed = (await callTool({}, 'lint', { doc, fix: true, ignore: ['long-sentence', 'heading-long'] })).structuredContent;
  assert.deepEqual(fixed.fixed, [{ rule: 'repeated-word', path: '/blocks/2', before: 'the the', after: 'the' }]);
  assert.deepEqual(fixed.problems, []);
});

test('check --sarif names both rules and gives a result for each', async () => {
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ blocks: [...long.blocks, ...doubled.blocks] }, null, 2));
  const r = await call(['check', '--sarif', 'docs']);
  assert.equal(r.status, 1, r.stderr);
  const [run] = JSON.parse(r.stdout).runs;
  const ids = run.tool.driver.rules.map((rule) => rule.id);
  for (const id of ['lint/long-sentence', 'lint/repeated-word']) {
    assert.ok(ids.includes(id), id);
    assert.ok(run.results.some((x) => x.ruleId === id), id);
  }
});
