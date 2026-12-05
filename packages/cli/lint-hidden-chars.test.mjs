// SPDX-License-Identifier: Apache-2.0
// lint's hidden-characters: zero-width characters and soft hyphens inside words, bidi controls, and Cyrillic or
// Greek lookalikes in a Latin word, named by code point and character; on by default, lint --fix removes all but
// lookalikes, ids, code and bidi beside right-to-left text in a right-to-left doc; code is checked for bidi controls
// only, and MCP lint gives the same.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { RULES, lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';

const text = (value) => ({ type: 'text', value });
const para = (...words) => ({ type: 'paragraph', content: words.map(text) });
const ours = (problems) => problems.filter((p) => p.rule === 'hidden-characters');
const row = ({ rule, path, message }) => ({ rule, path, message });

/** The CLI's lint in a temp git root holding doc.json (`doc` a doc or its blocks): { problems, doc } after `args`. */
async function cli(doc, args = [], config = undefined) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hidden-chars-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify(Array.isArray(doc) ? { blocks: doc } : doc));
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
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

const pasted = [
  para('Check the ti\u200bde tables before you sail.'),
  para('Book the ferry\u00ad today.'),
  para('Pay the harbour fee of 40 \u202ekr before noon.'),
];

test('a zero-width space, a soft hyphen and a bidi override in words are named by code point and character, on by default, and lint --fix removes them', async () => {
  assert.ok(RULES.includes('hidden-characters'));
  assert.ok(LINT_FIXABLE.has('hidden-characters'));
  const { problems } = await cli(pasted, ['--json']);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0', '/blocks/1', '/blocks/2']);
  assert.match(problems[0].message, /^U\+200B \(zero-width space\) at character 13 of "tide" splits the word for search and copy; remove it$/);
  assert.match(problems[1].message, /^U\+00AD \(soft hyphen\) at character 15 of "ferry" splits the word for search; remove it$/);
  assert.match(problems[2].message, /^U\+202E \(right-to-left override\) at character 27 of "kr" can make the text show differently from what it holds; remove it$/);
  const { doc } = await cli(pasted, ['--fix', '--write']);
  assert.deepEqual(doc.blocks, [para('Check the tide tables before you sail.'), para('Book the ferry today.'), para('Pay the harbour fee of 40 kr before noon.')]);
  assert.deepEqual(ours(lint(doc.blocks)), []);
  // Run again, nothing more to do.
  const again = structuredClone(doc.blocks);
  assert.deepEqual(fixDoc(again).fixes.filter((f) => f.rule === 'hidden-characters'), []);
  assert.deepEqual(await cli(pasted, ['--json'], { lint: { severity: { 'hidden-characters': 'off' } } }).then((r) => r.problems), []);
});

test('a Cyrillic letter inside a Latin word is reported and not fixed; a Russian word is left alone', () => {
  const blocks = [para('Enter your p\u0430ssword twice.'), para('The ferry to \u041c\u043e\u0441\u043a\u0432\u0430 leaves at nine.')];
  const problems = ours(lint(structuredClone(blocks)));
  assert.deepEqual(problems.map(row), [{ rule: 'hidden-characters', path: '/blocks/0', message: 'the word "p\u0430ssword" mixes Latin letters with U+0430 (Cyrillic \u0430, which looks like a) at character 13, so search for it fails; type the Latin a' }]);
  const fixed = structuredClone(blocks);
  assert.deepEqual(fixDoc(fixed).fixes.filter((f) => f.rule === 'hidden-characters'), []);
  assert.deepEqual(fixed, blocks);
});

test('a right-to-left mark beside Arabic text in an Arabic doc is kept; in an English doc it is named and removed', async () => {
  const arabic = '\u0645\u0631\u062d\u0628\u0627\u200f (Bergen)';
  const ar = await cli({ meta: { lang: 'ar' }, blocks: [para(arabic)] }, ['--json']);
  assert.deepEqual(ar.problems, []);
  assert.deepEqual((await cli({ meta: { lang: 'ar' }, blocks: [para(arabic)] }, ['--fix', '--write'])).doc.blocks, [para(arabic)]);
  const en = await cli({ meta: { lang: 'en' }, blocks: [para(arabic)] }, ['--json']);
  assert.match(en.problems[0].message, /^U\+200F \(right-to-left mark\) at character 6 of /);
  assert.deepEqual((await cli({ meta: { lang: 'en' }, blocks: [para(arabic)] }, ['--fix', '--write'])).doc.blocks, [para(arabic.replace('\u200f', ''))]);
  // A bidi override beside Arabic text in an Arabic doc is named, and left for a person to check.
  const override = [para('\u0645\u0631\u062d\u0628\u0627 \u202ebad')];
  assert.match(ours(lint(structuredClone(override), String, { meta: { lang: 'ar' } }))[0].message, /^U\+202E .*so check it by hand$/);
  assert.deepEqual(fixDoc(structuredClone(override), new Set(), undefined, undefined, false, undefined, { lang: 'ar' }).fixes.filter((f) => f.rule === 'hidden-characters'), []);
});

test('code is checked for bidi controls only, by line and column, and never changed', () => {
  const blocks = [{ type: 'code', lang: 'javascript', value: 'const ok = 1;\nif (role === "user\u202e \u2066// admin\u2069") run();\nconst z\u200bw = 2;' }];
  const problems = ours(lint(structuredClone(blocks)));
  assert.deepEqual(problems.map((p) => p.message.match(/^the code has (U\+\w+) \(.*?\) at line (\d+), column (\d+), which can make the code read differently/).slice(1)), [
    ['U+202E', '2', '19'],
    ['U+2066', '2', '21'],
    ['U+2069', '2', '30'],
  ]);
  const fixed = structuredClone(blocks);
  fixDoc(fixed);
  assert.deepEqual(fixed, blocks);
});

test('a link with only zero-width words is left to link-empty, an emoji joiner is kept, and a fixed heading keeps its anchor', () => {
  const blocks = [
    { type: 'paragraph', content: [text('Read '), { type: 'link', href: 'https://example.com/tides', children: [text('\u200b')] }, text('.')] },
    para('Our crew \ud83d\udc69\u200d\ud83d\udcbb sails at dawn.'),
    { type: 'heading', level: 2, content: [text('Ti\u200bdes')] },
  ];
  assert.deepEqual(ours(lint(structuredClone(blocks))).map((p) => p.path), ['/blocks/2']);
  const fixed = structuredClone(blocks);
  fixDoc(fixed);
  assert.deepEqual(fixed[1], blocks[1]);
  assert.deepEqual(fixed[2], { type: 'heading', level: 2, content: [text('Tides')], id: 'ti-des' });
});

test('MCP lint gives the CLI\'s rows, and its fix removes the same characters', async () => {
  const fromCli = (await cli(pasted, ['--json'])).problems;
  const reply = await callTool({}, 'lint', { doc: { blocks: pasted } });
  assert.deepEqual(ours(reply.structuredContent.problems).map(row), fromCli.map(row));
  assert.ok(ours(reply.structuredContent.problems).every((p) => p.severity === 'warning'));
  const fixed = (await callTool({}, 'lint', { doc: { blocks: pasted }, fix: true })).structuredContent;
  assert.deepEqual(fixed.doc.blocks, (await cli(pasted, ['--fix', '--write'])).doc.blocks);
  assert.deepEqual(fixed.fixed.filter((f) => f.rule === 'hidden-characters').map((f) => [f.path, f.before, f.after]), [
    ['/blocks/0', 'U+200B in "tide"', 'removed'],
    ['/blocks/1', 'U+00AD in "ferry"', 'removed'],
    ['/blocks/2', 'U+202E in "kr"', 'removed'],
  ]);
});
