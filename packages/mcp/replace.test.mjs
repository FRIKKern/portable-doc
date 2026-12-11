// SPDX-License-Identifier: Apache-2.0
// The replace tool rewrites words in one call, as portable-doc replace --write does, and lists each change as --json does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const doc = {
  title: 'Notes',
  blocks: [
    { id: 'gh', type: 'heading', level: 1, content: [text('Github notes')] },
    para(text('Push to Github, then '), { type: 'link', href: 'https://example.com/Github', children: [text('the repo')] }, text(' and run '), { type: 'code', value: 'git push Github' }),
  ],
};

const replace = async (args) => (await callTool({}, 'replace', args)).structuredContent;
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

// portable-doc replace --json on `input` piped to stdin: its rows without their file.
async function cli(args, input) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => JSON.stringify(input), stdinIsTTY: false };
  const status = await main(['replace', ...args, '-', '--json'], io);
  return { status, rows: JSON.parse(stdout).map(({ file, ...row }) => row) };
}

test('replace is listed, local, read-only and idempotent, and takes doc, old, new, ignore_case, word, regex and type', () => {
  const tool = TOOLS.find((t) => t.name === 'replace');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'old', 'new']);
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'old', 'new', 'ignore_case', 'word', 'regex', 'type']);
  assert.equal(tool.inputSchema.additionalProperties, false);
});

test('Github becomes GitHub in the heading and the paragraph, the link href and the code span untouched, as replace --json lists it', async () => {
  const before = structuredClone(doc);
  const reply = await callTool({}, 'replace', { doc, old: 'Github', new: 'GitHub' });
  assert.equal(reply.isError, undefined);
  const got = reply.structuredContent;
  assert.deepEqual(got.changes, [
    { path: '/blocks/0', before: 'Github notes', after: 'GitHub notes' },
    { path: '/blocks/1', before: 'Push to Github, then ', after: 'Push to GitHub, then ' },
  ]);
  assert.equal(got.count, 2);
  assert.equal(got.split, 0);
  assert.deepEqual(got.doc.blocks[0].content, [text('GitHub notes')]);
  const [lead, link, , code] = got.doc.blocks[1].content;
  assert.deepEqual(lead, text('Push to GitHub, then '));
  assert.equal(link.href, 'https://example.com/Github');
  assert.deepEqual(code, { type: 'code', value: 'git push Github' });
  assert.equal(got.doc.title, 'Notes');
  assert.equal(got.doc.blocks[0].id, 'gh');
  assert.deepEqual(doc, before, 'the doc sent is not changed');
  const shell = await cli(['Github', 'GitHub'], doc);
  assert.equal(shell.status, 1);
  assert.deepEqual(shell.rows, got.changes);
});

test('ignore_case matches any case; without it nothing changes and the doc comes back as sent', async () => {
  assert.equal((await replace({ doc, old: 'github', new: 'GitHub', ignore_case: true })).count, 2);
  assert.deepEqual(await replace({ doc, old: 'github', new: 'GitHub' }), { doc, changes: [], count: 0, split: 0 });
});

test('word matches whole words only', async () => {
  const got = await replace({ doc: [para(text('cat and catalog and concat'))], old: 'cat', new: 'dog', word: true });
  assert.deepEqual(got.doc, [para(text('dog and catalog and concat'))]);
  assert.deepEqual(got.changes, [{ path: '/blocks/0', before: 'cat and catalog and concat', after: 'dog and catalog and concat' }]);
});

test('regex fills $1 into each match, one change row per match', async () => {
  const sent = { blocks: [para(text('see v2.x and v3.x'))] };
  const got = await replace({ doc: sent, old: 'v(\\d+)\\.x', new: 'v$1.0', regex: true });
  assert.deepEqual(got.doc.blocks[0].content, [text('see v2.0 and v3.0')]);
  assert.deepEqual(got.changes, [
    { path: '/blocks/0', before: 'see v2.x and v3.x', after: 'see v2.0 and v3.x' },
    { path: '/blocks/0', before: 'see v2.x and v3.x', after: 'see v2.x and v3.0' },
  ]);
  assert.equal(got.count, 2);
  assert.deepEqual((await cli(['--regex', 'v(\\d+)\\.x', 'v$1.0'], sent)).rows, got.changes);
});

test('type heading, or its alias h2, changes only headings', async () => {
  for (const type of ['heading', 'h2']) {
    const got = await replace({ doc, old: 'Github', new: 'GitHub', type });
    assert.deepEqual(got.changes, [{ path: '/blocks/0', before: 'Github notes', after: 'GitHub notes' }], type);
    assert.deepEqual(got.doc.blocks[1], doc.blocks[1], type);
  }
});

test('a match split across marks is counted in split, not changed', async () => {
  const sent = [para(text('Git'), text('hub', ['bold']))];
  assert.deepEqual(await replace({ doc: sent, old: 'Github', new: 'GitHub' }), { doc: sent, changes: [], count: 0, split: 1 });
});

test('an empty old, old equal to new, word with regex, a bad or empty-matching pattern and an unknown type are InvalidParams naming it', async () => {
  await assert.rejects(callTool({}, 'replace', { doc, old: '', new: 'x' }), invalid(/old must be the words to replace/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'Github', new: 'Github' }), invalid(/old and new are the same/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'a', new: 'b', word: true, regex: true }), invalid(/word cannot go with regex/));
  await assert.rejects(callTool({}, 'replace', { doc, old: '(', new: 'b', regex: true }), invalid(/regex: old "\(" is not a regular expression/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'a*', new: 'b', regex: true }), invalid(/matches empty text/));
  await assert.rejects(callTool({}, 'replace', { doc, old: 'a', new: 'b', type: 'headng' }), invalid(/unknown block type "headng"; Did you mean "heading"\?/));
  await assert.rejects(callTool({}, 'replace', { doc: { title: 'x' }, old: 'a', new: 'b' }), invalid(/doc must be/));
});

// task-1826ce553d8515a1: the stdio server is single-threaded, so a pattern that backtracks without end would stall every later call.
// The handler runs before callTool's promise is made, so underBudget measures all of its work; settled turns a refusal into a value.
const settled = (call) => call.then(() => null, (e) => e);

test('a regex that backtracks without end, such as (a+)+$ over 30 a and !, is InvalidParams within 1 s', async () => {
  const sent = [para(text(`${'a'.repeat(30)}!`))];
  const error = await underBudget(1000, () => settled(callTool({}, 'replace', { doc: sent, old: '(a+)+$', new: 'b', regex: true })));
  assert.ok(invalid(/matching old "\(a\+\)\+\$" took longer than \d+ ms/)(error));
  const after = await replace({ doc: sent, old: 'a!', new: 'b!', regex: true });
  assert.equal(after.count, 1, 'a later call still answers');
});

test('other patterns that backtrack, with alternation, lookaround, backreferences or \\p classes, are stopped within 1 s too', async () => {
  const cases = [
    ['(a|a)+$', 'a'.repeat(40) + '!'],
    ['(a|aa)+$', 'a'.repeat(60) + '!'],
    ['(.*a){20}$', 'a'.repeat(60) + '!'],
    ['(?:a+)+b', 'a'.repeat(40)],
    ['((?=a)(a+)\\2?)+$', 'a'.repeat(40) + '!'],
    ['(?=(a|a)+$)a', 'a'.repeat(40) + '!'],
    ['(?<=c(a|a)+)!', 'a'.repeat(40) + '!'],
    ['^(\\p{L}+)+$', 'a'.repeat(40) + '!'],
    ['(\\w+\\s?)+$', 'word '.repeat(30) + '!'],
    ['(a+)+$', `${'a'.repeat(30)}!\n`.repeat(50)],
  ];
  for (const [old, value] of cases) {
    const error = await underBudget(1000, () => settled(callTool({}, 'replace', { doc: [para(text(value))], old, new: 'b', regex: true })));
    assert.ok(error && invalid(/took longer than/)(error), old);
  }
});

test('an old over 4096 characters is InvalidParams before any pattern is compiled; the slowest patterns at the cap answer within 1 s', async () => {
  const sent = [para(text('hello'))];
  for (const [old, regex] of [['[\\p{L}\\p{N}]'.repeat(160_000), true], ['[\\p{L}\\p{Lu}\\p{Ll}\\p{N}\\p{Sc}]'.repeat(50_000), true], ['a'.repeat(30_000), false]]) {
    const error = await underBudget(1000, () => settled(callTool({}, 'replace', { doc: sent, old, new: 'x', regex, ignore_case: true })));
    assert.ok(invalid(/old is \d+ characters; at most 4096 are matched/)(error), old.slice(0, 20));
  }
  const fill = (unit) => unit.repeat(Math.floor(4096 / unit.length));
  for (const old of [fill('[\\p{L}\\p{Lu}\\p{Ll}\\p{N}\\p{Sc}]'), fill('\\p{L}'), fill('\\p{L}{1000}'), Array.from({ length: 800 }, (_, i) => `w${i}`).join('|').slice(0, 4096).replace(/\|w?\d*$/, '')]) {
    assert.ok(old.length <= 4096);
    const error = await underBudget(1000, () => settled(callTool({}, 'replace', { doc: sent, old, new: 'x', regex: true, ignore_case: true })));
    if (error) assert.ok(invalid(/took longer than/)(error), old.slice(0, 20));
  }
});

// Whether this Node compiles `source` with the i and u flags. V8 compiles a pattern when it is first used, and some
// builds run out of stack there long before MAX_PATTERN: Homebrew's node@22 from about 2,000 plain letters, where
// the official Node 22 compiles 32,000. The tool refuses such a pattern as too large (time-limit.js, tooDeep).
function compiles(source) {
  try {
    new RegExp(source, 'iu').test('');
    return true;
  } catch (error) {
    if (/: Stack overflow$/.test(error.message)) return false;
    throw error;
  }
}

test('plain words are matched under the same limit: aaa…ab with ignore_case over a million a is stopped within 1 s', async (ctx) => {
  const old = `${'a'.repeat(4000)}b`;
  const error = await underBudget(1000, () => settled(callTool({}, 'replace', { doc: [para(text('a'.repeat(1_000_000)))], old, new: 'c', ignore_case: true })));
  if (compiles(old)) assert.ok(invalid(/took longer than \d+ ms, so it was stopped; send fewer blocks or shorter words/)(error));
  else {
    ctx.diagnostic(`this Node (${process.execPath}) runs out of stack compiling 4001 letters with the i and u flags, so the clock is not reached; the refusal is checked instead`);
    assert.ok(invalid(/too large \(this Node ran out of stack compiling the pattern/)(error));
  }
});

test('a replacement too large to build, such as $` a hundred thousand times, is InvalidParams, not an internal error', async () => {
  const error = await underBudget(1000, () => settled(callTool({}, 'replace', { doc: [para(text(`${'b'.repeat(10_000)}a`))], old: 'a', new: '$`'.repeat(100_000), regex: true })));
  assert.ok(invalid(/too large/)(error));
});

test('a cheap pattern with very many matches is refused, not built into a reply past the limit', async () => {
  const sent = [para(text('a'.repeat(1_000_000)))];
  for (const [old, to, regex] of [['a', "$'", true], ['a', 'b', true], ['a', 'b', false]]) {
    const error = await underBudget(1000, () => settled(callTool({}, 'replace', { doc: sent, old, new: to, regex })));
    assert.ok(invalid(/over the \d+ bytes one reply may carry|took longer than/)(error), `${old} -> ${to}`);
  }
});
