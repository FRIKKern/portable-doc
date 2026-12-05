// SPDX-License-Identifier: Apache-2.0
// lint's link-empty: a link to no address, "#", "#!" or javascript:void(0), and one with only zero-width
// characters for words; on by default in every profile, lint --fix unwraps the placeholder ones keeping their
// words, a link with no words (empty, spaces or zero-width) is told only, a link around an image with alt text has words, and MCP lint gives the same.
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

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const link = (href, words) => ({ type: 'link', href, children: words === '' ? [] : [text(words)] });
const ours = (problems) => problems.filter((p) => p.rule === 'link-empty');
const row = ({ rule, path, message }) => ({ rule, path, message });

/** The CLI's lint in a temp git root holding doc.json of `blocks`: { problems, doc } after `args`. */
async function cli(blocks, args = [], config = undefined) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'link-empty-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify({ blocks }));
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', 'doc.json', ...args], io);
    assert.ok(r.status < 2, r.stderr);
    const doc = JSON.parse(fs.readFileSync('doc.json', 'utf8'));
    return { problems: args.includes('--json') ? ours(JSON.parse(r.stdout)) : null, doc, stdout: r.stdout };
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
}

const placeholders = [
  para(text('See the '), link('', 'tide tables'), text('.')),
  para(text('See the '), link('#', 'harbour map'), text('.')),
  para(text('See the '), link('javascript:void(0)', 'fuel prices'), text('.')),
  para(text('See the '), text('weather', [{ type: 'link', href: '#!' }, 'bold']), text('.')),
];

test('links to "", "#", "javascript:void(0)" and "#!" are flagged, on by default, each once', async () => {
  assert.ok(RULES.includes('link-empty'));
  assert.ok(LINT_FIXABLE.has('link-empty'));
  const { problems } = await cli(placeholders, ['--json']);
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0', '/blocks/1', '/blocks/2', '/blocks/3']);
  assert.match(problems[0].message, /^the link "tide tables" goes to \(no address\), a placeholder that leads nowhere/);
  assert.match(problems[1].message, /^the link "harbour map" goes to "#", a placeholder/);
  assert.match(problems[2].message, /^the link "fuel prices" goes to "javascript:void\(0\)", a placeholder/);
  // link-self leaves "#" to link-empty: one problem a link, not two.
  assert.deepEqual(lint(structuredClone(placeholders)).map((p) => p.rule), ['link-empty', 'link-empty', 'link-empty', 'link-empty']);
  assert.deepEqual(ours(lint([para(link('javascript: void(0);', 'Fuel'))])).length, 1);
  assert.deepEqual(await cli(placeholders, ['--json'], { lint: { severity: { 'link-empty': 'off' } } }).then((r) => r.problems), []);
});

test('lint --fix unwraps each placeholder link, its words left as plain text with their other marks', async () => {
  const { doc } = await cli(placeholders, ['--fix', '--write']);
  assert.deepEqual(doc.blocks, [
    para(text('See the '), text('tide tables'), text('.')),
    para(text('See the '), text('harbour map'), text('.')),
    para(text('See the '), text('fuel prices'), text('.')),
    para(text('See the '), text('weather', ['bold']), text('.')),
  ]);
  assert.deepEqual(ours(lint(doc.blocks)), []);
  // Run again, nothing more to do.
  const again = structuredClone(doc.blocks);
  assert.deepEqual(fixDoc(again).fixes.filter((f) => f.rule === 'link-empty'), []);
  assert.deepEqual(again, doc.blocks);
});

test('a link with no visible words is flagged and not fixed: zero-width words by link-empty, empty or spaces by link-words; an image with alt has words', async () => {
  const blocks = [
    para(text('Read '), link('https://example.com/tides', '\u200b'), text('.')),
    para(text('Read '), link('#', '\u200b\u2060'), text('.')),
    para(link('https://example.com/harbour', '')),
    para(text('Read '), link('https://example.com/fuel', '   '), text('.')),
    para({ type: 'link', href: 'https://example.com/harbour', children: [text('\u200b'), { type: 'image', src: 'harbour.jpg', alt: 'The harbour at dawn' }] }),
    { type: 'image', src: 'harbour.jpg', alt: 'The harbour at dawn', href: 'https://example.com/harbour' },
  ];
  const problems = ours(lint(structuredClone(blocks)));
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0', '/blocks/1']);
  assert.match(problems[0].message, /^the link to https:\/\/example\.com\/tides has only invisible characters for words, so there is nothing to click/);
  assert.match(problems[1].message, /^the link goes to "#", a placeholder/);
  assert.deepEqual(lint(structuredClone(blocks)).filter((p) => p.rule === 'link-words').map((p) => p.path), ['/blocks/2', '/blocks/3']);
  const fixed = structuredClone(blocks);
  assert.deepEqual(fixDoc(fixed).fixes.filter((f) => f.rule === 'link-empty'), []);
  assert.deepEqual(fixed, blocks);
});

test('a card\'s own href "#" is told and left; a placeholder around an image with alt is unwrapped to the image', () => {
  const image = { type: 'image', src: 'harbour.jpg', alt: 'The harbour at dawn' };
  const blocks = [{ type: 'card', title: 'Harbour', href: '#' }, para({ type: 'link', href: '#', children: [image] })];
  assert.deepEqual(ours(lint(structuredClone(blocks))).map((p) => [p.path, p.message.slice(0, 30)]), [['/blocks/0', 'the card block\'s link goes to '], ['/blocks/1', 'the link goes to "#", a placeh']]);
  const fixed = structuredClone(blocks);
  assert.deepEqual(fixDoc(fixed).fixes.filter((f) => f.rule === 'link-empty'), [{ rule: 'link-empty', path: '/blocks/1', message: 'link to # -> plain text' }]);
  assert.deepEqual(fixed, [blocks[0], para(image)]);
});

test('MCP lint gives the CLI\'s rows, and its fix unwraps the same links', async () => {
  const fromCli = (await cli(placeholders, ['--json'])).problems;
  const reply = await callTool({}, 'lint', { doc: { blocks: placeholders } });
  assert.deepEqual(ours(reply.structuredContent.problems).map(row), fromCli.map(row));
  const fixed = (await callTool({}, 'lint', { doc: { blocks: placeholders }, fix: true })).structuredContent;
  assert.deepEqual(fixed.doc.blocks, (await cli(placeholders, ['--fix', '--write'])).doc.blocks);
  assert.deepEqual(fixed.fixed.filter((f) => f.rule === 'link-empty').map((f) => [f.path, f.before, f.after]), [
    ['/blocks/0', 'link to (no address)', 'plain text'],
    ['/blocks/1', 'link to #', 'plain text'],
    ['/blocks/2', 'link to javascript:void(0)', 'plain text'],
    ['/blocks/3', 'link to #!', 'plain text'],
  ]);
});

test('on by default in every profile, as a warning', async () => {
  for (const profile of ['relaxed', 'strict']) {
    const reply = await callTool({}, 'lint', { doc: { blocks: placeholders }, profile });
    const rows = ours(reply.structuredContent.problems);
    assert.equal(rows.length, 4, profile);
    assert.ok(rows.every((p) => p.severity === 'warning'), profile);
  }
});
