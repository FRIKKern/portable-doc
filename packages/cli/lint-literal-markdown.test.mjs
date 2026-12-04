// SPDX-License-Identifier: Apache-2.0
// literal-markdown: a paragraph whose text still shows Markdown pasted as plain text (**bold**, [words](https://…),
// lines starting # , - , * or 1.) is flagged; code marks and code blocks are not. lint --fix reads it with the
// Markdown importer into marks, headings, lists and links, the paragraph's id on the first block, and leaves
// (saying why) what it cannot read back with every word. MCP lint gives what the CLI gives.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';
import { literalMarkdownProblems } from './lint-literal-markdown.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const doc = () => ({
  blocks: [
    para('**Note** see [docs](https://example.com/docs)'),
    { type: 'paragraph', id: 'packing', content: [text('- water\n- rope\n- fuel')] },
    para('Tie a single * knot.'),
    para('Run ', text('a ** b ** c', ['code']), ' to multiply.'),
    { type: 'code', lang: 'markdown', value: '**Note** see [docs](https://example.com/docs)\n- one\n- two' },
    para(text('**Note**', ['em']), ' is set in italics.'),
  ],
});
const ours = (problems) => problems.filter((p) => p.rule === 'literal-markdown');

/** The CLI's reply to `args`, run in a temp git root holding doc.json. */
async function cli(args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'literal-markdown-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
    fs.rmSync(dir, { recursive: true });
  }
  return r;
}

test('Markdown typed as text is flagged; a single star, stars in a code mark and a code block are not', async () => {
  const r = await cli(['lint', 'doc.json', '--json', '--only', 'literal-markdown']);
  assert.equal(r.status, 1, r.stderr);
  const problems = JSON.parse(r.stdout);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0', '/blocks/1', '/blocks/5']);
  assert.equal(problems[0].message, 'the paragraph shows Markdown as typed ("**Note**"), so readers see the marks; lint --fix reads it as Markdown');
  assert.equal(problems[1].message, 'the paragraph shows Markdown as typed ("- rope"), so readers see the marks; lint --fix reads it as Markdown');
  assert.match(problems[2].message, /lint --fix leaves it, as it holds marks, links or other inline nodes already; fix it by hand$/);
  assert.deepEqual(ours(lint(doc().blocks)), problems);
});

test('lint --fix gives a bold run and a link, a list keeping the id, and leaves the marked paragraph', async () => {
  const r = await cli(['lint', 'doc.json', '--fix', '--only', 'literal-markdown']);
  assert.match(r.stderr, /doc\.json: fixed literal-markdown at \/blocks\/0: Markdown text -> paragraph\n/);
  assert.match(r.stderr, /doc\.json: fixed literal-markdown at \/blocks\/1: Markdown text -> list\n/);
  const fixed = JSON.parse(r.stdout).blocks;
  assert.deepEqual(fixed[0], {
    type: 'paragraph',
    content: [{ type: 'strong', children: [text('Note')] }, text(' see '), { type: 'link', href: 'https://example.com/docs', children: [text('docs')] }],
  });
  assert.deepEqual(fixed[1], { type: 'list', ordered: false, items: [[text('water')], [text('rope')], [text('fuel')]], id: 'packing' });
  assert.deepEqual(fixed.slice(2), doc().blocks.slice(2));
  assert.deepEqual(ours(lint(fixed)).map((p) => p.path), ['/blocks/5']);
});

test('a heading line splits the paragraph, later fixes see the new blocks, and a second fix finds nothing', () => {
  const blocks = [{ type: 'heading', level: 1, content: [text('Harbour')] }, para('### Fuel:\nThe dock sells diesel.'), para('Moor at the **north** quay.')];
  const { fixes } = fixDoc(blocks);
  assert.deepEqual(fixes.map((f) => [f.rule, f.path, f.message]), [
    ['heading-jump', '/blocks/1', 'h3 -> h2'],
    ['heading-punctuation', '/blocks/1', 'Fuel: -> Fuel'],
    ['literal-markdown', '/blocks/1', 'Markdown text -> heading, paragraph'],
    ['literal-markdown', '/blocks/2', 'Markdown text -> paragraph'],
  ]);
  assert.deepEqual(blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'paragraph']);
  assert.deepEqual(fixDoc(blocks).fixes, []);
});

test('MCP lint reports what the CLI reports, and fix makes the same blocks', async () => {
  const { problems } = (await callTool({}, 'lint', { doc: doc(), only: ['literal-markdown'] })).structuredContent;
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), JSON.parse((await cli(['lint', 'doc.json', '--json', '--only', 'literal-markdown'])).stdout));
  const reply = (await callTool({}, 'lint', { doc: doc(), fix: true, only: ['literal-markdown'] })).structuredContent;
  assert.deepEqual(reply.fixed, [
    { rule: 'literal-markdown', path: '/blocks/0', before: 'Markdown text', after: 'paragraph' },
    { rule: 'literal-markdown', path: '/blocks/1', before: 'Markdown text', after: 'list' },
  ]);
  assert.equal(reply.doc.blocks[1].id, 'packing');
  assert.equal(reply.valid, true);
});

test('matching is linear: long runs of unmatched markers take well under a second', () => {
  const hostile = ['**a '.repeat(50_000), '['.repeat(100_000), '[a](https://x'.repeat(20_000), '__a '.repeat(50_000), '#'.repeat(100_000)].join(' ');
  assert.deepEqual(underBudget(1000, () => literalMarkdownProblems([para(hostile)])), []);
});
