// SPDX-License-Identifier: Apache-2.0
// lint's long-sentence and repeated-word rules: a sentence of prose over --max-sentence-words, and a
// word said twice in a row, which lint --fix takes out with the marks kept; MCP lint, the playground and check --sarif name both.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { lintOf } from '../../scripts/playground/lint.js';
import { TOOLS, callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-sentence-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const forty = `${Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ')}.`;
const text = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const paragraph = (...content) => ({ type: 'paragraph', content });
const bold = [{ type: 'bold' }];
const long = { blocks: [{ type: 'heading', level: 2, content: [text(forty)] }, paragraph(text(forty)), paragraph(text('Boats leave at noon.'))] };
const twice = { blocks: [paragraph(text('Moor at the '), text('the', bold), text(' fuel dock.'))] };

function file(name, doc) {
  const at = path.join(tmp, name);
  fs.writeFileSync(at, JSON.stringify(doc));
  return at;
}

test('a 40-word sentence is flagged by default and not with --max-sentence-words 50; a 40-word heading is not', async () => {
  const at = file('long.json', long);
  const r = await call(['lint', '--no-config', '--json', at]);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [{ rule: 'long-sentence', path: '/blocks/1', message: 'the sentence "word0 word1 word2 word3 word4 word5 …" has 40 words, more than 35; split it' }]);
  const roomy = await call(['lint', '--no-config', '--max-sentence-words', '50', at]);
  assert.equal(roomy.status, 0, roomy.stdout + roomy.stderr);
  const bad = await call(['lint', '--no-config', '--max-sentence-words', '4', at]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--max-sentence-words takes a whole number from 5/);
});

test('"the the" across a bold boundary is flagged, and --fix takes the first out, keeping the bold', async () => {
  const at = file('twice.json', twice);
  const r = await call(['lint', '--no-config', '--json', at]);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [{ rule: 'repeated-word', path: '/blocks/0', message: '"the the" says a word twice; take one out' }]);
  const fixed = await call(['lint', '--no-config', '--fix', '--write', at]);
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  assert.equal(fixed.stderr, `${at}: fixed repeated-word at /blocks/0: the the -> the\n`);
  assert.deepEqual(JSON.parse(fs.readFileSync(at, 'utf8')).blocks[0].content, [text('Moor at '), text('the', bold), text(' fuel dock.')]);
});

test('numbers, pairs that are right twice, words apart and code are left alone; any case counts', () => {
  const quiet = [paragraph(text('He said that that boat sails 10 10 times. Go, go now.')), { type: 'code', value: 'the the' }, paragraph(text('the'), { type: 'inlineCode', value: 'the' })];
  assert.deepEqual(lint(quiet), []);
  assert.deepEqual(lint([paragraph(text('The the tide turns.'))]).map((p) => p.message), ['"The the" says a word twice; take one out']);
});

test('MCP lint and the playground list both rules; MCP takes max_sentence_words and fixes the repeat', async () => {
  const tool = TOOLS.find((t) => t.name === 'lint');
  for (const rule of ['long-sentence', 'repeated-word']) assert.ok(tool.inputSchema.properties.ignore.items.enum.includes(rule), rule);
  assert.equal(tool.inputSchema.properties.max_sentence_words.default, 35);
  const doc = { blocks: [...long.blocks, ...twice.blocks] };
  const rules = async (args) => (await callTool({}, 'lint', { doc, ...args })).structuredContent.problems.map((p) => [p.rule, p.path]);
  assert.deepEqual(await rules({}), [['long-sentence', '/blocks/1'], ['repeated-word', '/blocks/3']]);
  assert.deepEqual(lintOf(doc).list.map((p) => [p.rule, p.path]), await rules({}));
  assert.deepEqual(await rules({ max_sentence_words: 50 }), [['repeated-word', '/blocks/3']]);
  const out = (await callTool({}, 'lint', { doc, fix: true, only: ['repeated-word'] })).structuredContent;
  assert.deepEqual(out.fixed, [{ rule: 'repeated-word', path: '/blocks/3', before: 'the the', after: 'the' }]);
  assert.deepEqual(out.problems, []);
});

test('check --sarif names both rules', async () => {
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(twice));
  const r = await call(['check', '--sarif', '--no-config', dir]);
  assert.equal(r.status, 1, r.stderr);
  const [run] = JSON.parse(r.stdout).runs;
  const ids = run.tool.driver.rules.map((rule) => rule.id);
  for (const id of ['lint/long-sentence', 'lint/repeated-word']) assert.ok(ids.includes(id), id);
  assert.deepEqual(run.results.map((x) => x.ruleId), ['lint/repeated-word']);
});
