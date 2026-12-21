// SPDX-License-Identifier: Apache-2.0
// lint's hidden-characters: zero-width characters, soft hyphens and bidi controls in text and ids, bidi controls
// in code, and Cyrillic or Greek lookalikes in Latin words, each by code point and character; on by default,
// lint --fix takes the invisible ones out of text and leaves lookalikes, a bidi mark in an Arabic doc stays,
// and MCP lint gives the same.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { RULES, lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';
import { hiddenCharProblems } from './lint-hidden-chars.js';

const text = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [text(value)] });
const ours = (problems) => problems.filter((p) => p.rule === 'hidden-characters');
const row = ({ rule, path, message }) => ({ rule, path, message });

/** The CLI's lint in a temp git root holding doc.json of `doc`: { problems, doc } after `args`. */
async function cli(doc, args = []) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hidden-chars-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify(doc));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', 'doc.json', ...args], io);
    assert.ok(r.status < 2, r.stderr);
    return { problems: args.includes('--json') ? ours(JSON.parse(r.stdout)) : null, doc: JSON.parse(fs.readFileSync('doc.json', 'utf8')) };
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
}

const pasted = {
  blocks: [
    para('Send the pay\u200bment today.'),
    para('The total is 100\u202e USD.'),
    para('Your p\u0430ssword expires soon.'),
    { type: 'code', language: 'js', code: 'const ok = "\u200b"; // admin\u202e\u2066 only' },
  ],
};

test('a zero-width space, a bidi override and a lookalike are named by code point and character, on by default as a warning', async () => {
  assert.ok(RULES.includes('hidden-characters'));
  assert.ok(LINT_FIXABLE.has('hidden-characters'));
  const { problems } = await cli(pasted, ['--json']);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0', '/blocks/1', '/blocks/2', '/blocks/3', '/blocks/3']);
  assert.equal(problems[0].message, 'a zero-width character (U+200B) at character 13 of the text, in "pay\\u200bment"; it splits the word for search and copy, so take it out (lint --fix does)');
  assert.match(problems[1].message, /^a bidi control \(U\+202E\) at character 17 of the text, in "100\\u202e"; it can make the text show other than it reads/);
  assert.equal(problems[2].message, 'the Cyrillic \u0430 (U+0430) at character 7 of the text looks like Latin a in the word "p\u0430ssword", so search misses it; retype the letter');
  // Code is read for bidi controls only: the zero-width space in its string is the code's.
  assert.match(problems[3].message, /^a bidi control \(U\+202E\) at character \d+ of the code block; .* take it out unless the code needs it$/);
  assert.match(problems[4].message, /^a bidi control \(U\+2066\)/);
  const reply = await callTool({}, 'lint', { doc: pasted });
  assert.ok(ours(reply.structuredContent.problems).every((p) => p.severity === 'warning'));
});

test('--fix takes the zero-width space and the override out of text, and leaves the lookalike and the code', async () => {
  const { doc } = await cli(pasted, ['--fix', '--write']);
  assert.deepEqual(doc.blocks, [para('Send the payment today.'), para('The total is 100 USD.'), pasted.blocks[2], pasted.blocks[3]]);
  const again = await cli(doc, ['--json']);
  assert.deepEqual(again.problems.map((p) => p.path), ['/blocks/2', '/blocks/3', '/blocks/3']);
});

test('a right-to-left mark in an Arabic doc, a joiner in an emoji or Persian, and a soft hyphen in an id', async () => {
  const arabic = { meta: { lang: 'ar' }, blocks: [para('\u0627\u0644\u0645\u062c\u0645\u0648\u0639 100\u200f USD'), para('Windows\u200f 11')] };
  assert.deepEqual((await cli(arabic, ['--json'])).problems, []);
  assert.deepEqual((await cli(arabic, ['--fix', '--write'])).doc, arabic);
  // The same marks in an English doc: the Arabic words keep theirs, the Latin run's goes.
  const english = { meta: { lang: 'en' }, blocks: arabic.blocks };
  assert.deepEqual((await cli(english, ['--json'])).problems.map((p) => p.path), ['/blocks/1']);
  const joins = [para('Family: \u{1f468}\u200d\u{1f469}\u200d\u{1f467}'), para('\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645')];
  assert.deepEqual(ours(lint(structuredClone(joins))), []);
  const id = [{ type: 'heading', level: 2, id: 'set\u00adup', content: [text('Setup')] }];
  assert.match(ours(lint(id))[0].message, /^a soft hyphen \(U\+00AD\) at character 4 of the id, in "set\u00adup"; it splits the word for search and copy, so rename it and the links to it$/);
  assert.deepEqual(fixDoc(structuredClone(id)).fixes.filter((f) => f.rule === 'hidden-characters'), []);
});

test('code names its bidi controls when it also holds a Hebrew letter, and in a right-to-left doc', async () => {
  const block = { type: 'code', language: 'js', code: 'const ok = 1; // \u05e9 admin\u202e\u2066 only' };
  const named = (problems) => problems.map((p) => p.message.match(/^a bidi control \((U\+[0-9A-F]+)\)/)?.[1]);
  assert.deepEqual(named(ours(lint([block]))), ['U+202E', 'U+2066']);
  assert.deepEqual(named((await cli({ meta: { lang: 'ar' }, blocks: [block] }, ['--json'])).problems), ['U+202E', 'U+2066']);
});

test('a link of only zero-width words is link-empty\'s, not told twice', () => {
  const blocks = [{ type: 'paragraph', content: [text('Read '), { type: 'link', href: 'https://example.com/tides', children: [text('\u200b')] }] }];
  assert.deepEqual(lint(blocks).map((p) => p.rule), ['link-empty']);
});

test('MCP lint gives the CLI\'s rows, and its fix the CLI\'s doc', async () => {
  const fromCli = (await cli(pasted, ['--json'])).problems;
  const reply = await callTool({}, 'lint', { doc: pasted });
  assert.deepEqual(ours(reply.structuredContent.problems).map(row), fromCli.map(row));
  const fixed = (await callTool({}, 'lint', { doc: pasted, fix: true })).structuredContent;
  assert.deepEqual(fixed.doc.blocks, (await cli(pasted, ['--fix', '--write'])).doc.blocks);
  assert.deepEqual(fixed.fixed.filter((f) => f.rule === 'hidden-characters').map((f) => [f.path, f.before, f.after]), [
    ['/blocks/0', 'U+200B', 'removed'],
    ['/blocks/1', 'U+202E', 'removed'],
  ]);
});

test('each hidden character names the word around it: from the space before it to the space after, at the start or the end; a U+FEFF is a space to the words beside it', () => {
  const messages = hiddenCharProblems([para('\u200bgo  st\u00adop\ufeffnow\u00a0\u200dend\u200b')]).map((p) => p.message);
  const told = (what, at, word) => `${what} at character ${at} of the text, in "${word}"; it splits the word for search and copy, so take it out (lint --fix does)`;
  assert.deepEqual(messages, [
    told('a zero-width character (U+200B)', 1, '\u200bgo'),
    told('a soft hyphen (U+00AD)', 8, 'st\u00adop'),
    told('a zero-width character (U+FEFF)', 11, 'st\u00adop\ufeffnow'),
    told('a zero-width character (U+200D)', 16, '\u200dend\u200b'),
    told('a zero-width character (U+200B)', 20, '\u200dend\u200b'),
  ]);
});

test('a paragraph of 20,000 hidden characters is read once, not once per character', () => {
  const problems = underBudget(250, () => hiddenCharProblems([para('a\u200b b\u00ad '.repeat(10000))]));
  assert.equal(problems.length, 20000);
  assert.equal(problems[0].message, 'a zero-width character (U+200B) at character 2 of the text, in "a\u200b"; it splits the word for search and copy, so take it out (lint --fix does)');
  assert.equal(problems[19999].message, 'a soft hyphen (U+00AD) at character 59999 of the text, in "b\u00ad"; it splits the word for search and copy, so take it out (lint --fix does)');
});

test('a word of 20,000 hidden characters is cut once for all their messages, not once per character', () => {
  const problems = underBudget(250, () => hiddenCharProblems([para('a\u200b'.repeat(20000))], undefined, () => '\u2026'));
  assert.equal(problems.length, 20000);
  assert.equal(problems[0].message, 'a zero-width character (U+200B) at character 2 of the text, in "\u2026"; it splits the word for search and copy, so take it out (lint --fix does)');
  assert.equal(problems[19999].message, 'a zero-width character (U+200B) at character 40000 of the text, in "\u2026"; it splits the word for search and copy, so take it out (lint --fix does)');
});
