// SPDX-License-Identifier: Apache-2.0
// footnote-unused and footnote-missing: a note no [n] marker uses, and a marker [n] with no note n,
// read as the footnote import numbers markers; lint --fix --fix-footnotes removes the unused note and
// renumbers the rest, plain --fix leaves notes alone, and MCP lint names both rules.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOOLS, callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const words = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const notes = (...texts) => ({ type: 'footnote', notes: texts.map((text) => ({ text })) });
const doc = () => ({
  blocks: [
    words('High water is at six.[1] Low water is at noon.[3]'),
    { type: 'code', lang: 'js', code: 'tides[2] = "spring";' },
    words('The ferry runs twice a day.[4]'),
    notes('Spring tides run higher.', 'Tide tables are printed yearly.', 'Neap tides run lower.'),
  ],
});
const rules = (blocks) => lint(blocks).filter((p) => p.rule.startsWith('footnote-'));

test('a note no marker uses is footnote-unused, and a marker with no note is footnote-missing; code is no marker', () => {
  assert.deepEqual(rules(doc().blocks), [
    { rule: 'footnote-unused', path: '/blocks/3', message: 'note 2 ("Tide tables are printed yearly.") has no [2] marker in the doc; refer to it or remove it' },
    { rule: 'footnote-missing', path: '/blocks/2', message: 'the marker [4] has no note 4: the footnote block holds 3 notes; write the note or remove the marker' },
  ]);
});

test('a doc with no footnote block has no footnote problems, so [4] may be anything', () => {
  assert.deepEqual(rules([words('See step [4] of the guide.')]), []);
});

test('lint --fix --fix-footnotes removes note 2 and renumbers [3] and note 3 to 2; the marker with no note is left', async () => {
  const r = await call(['lint', '--fix', '--fix-footnotes'], JSON.stringify(doc()));
  assert.equal(r.status, 1, r.stderr);
  const fixed = JSON.parse(r.stdout).blocks;
  assert.equal(fixed[0].content[0].value, 'High water is at six.[1] Low water is at noon.[2]');
  assert.equal(fixed[1].code, 'tides[2] = "spring";');
  assert.equal(fixed[2].content[0].value, 'The ferry runs twice a day.[4]');
  assert.deepEqual(fixed[3].notes, [{ text: 'Spring tides run higher.' }, { text: 'Neap tides run lower.' }]);
  assert.match(r.stderr, /^<stdin>: fixed footnote-unused at \/blocks\/3: note 2 -> removed\n<stdin>: fixed footnote-unused at \/blocks\/3: \[3\] -> \[2\]\n/);
  assert.match(r.stderr, /footnote-missing at \/blocks\/2: the marker \[4\] has no note 4: the footnote block holds 2 notes/);
  assert.doesNotMatch(r.stderr, /<stdin>: footnote-unused/);
});

test('plain lint --fix leaves every note, and --fix-footnotes without --fix is a usage error', async () => {
  const r = await call(['lint', '--fix'], JSON.stringify(doc()));
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), doc());
  assert.match(r.stderr, /footnote-unused at \/blocks\/3: note 2/);
  const bad = await call(['lint', '--fix-footnotes'], JSON.stringify(doc()));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--fix-footnotes .* goes with --fix/);
});

test('MCP lint names both rules, lists them, and fix_footnotes fixes as the CLI does', async () => {
  const tool = TOOLS.find((t) => t.name === 'lint');
  for (const rule of ['footnote-unused', 'footnote-missing']) {
    assert.ok(tool.description.includes(rule), rule);
    assert.ok(tool.inputSchema.properties.ignore.items.enum.includes(rule), rule);
  }
  const listed = (await callTool({}, 'lint', { doc: doc() })).structuredContent.problems.map((p) => [p.rule, p.path]);
  assert.deepEqual(listed, [['footnote-unused', '/blocks/3'], ['footnote-missing', '/blocks/2']]);
  const kept = (await callTool({}, 'lint', { doc: doc(), fix: true })).structuredContent;
  assert.deepEqual(kept.fixed, []);
  const out = (await callTool({}, 'lint', { doc: doc(), fix: true, fix_footnotes: true })).structuredContent;
  assert.deepEqual(out.fixed, [
    { rule: 'footnote-unused', path: '/blocks/3', before: 'note 2', after: 'removed' },
    { rule: 'footnote-unused', path: '/blocks/3', before: '[3]', after: '[2]' },
  ]);
  assert.equal(out.doc.blocks[0].content[0].value, 'High water is at six.[1] Low water is at noon.[2]');
  assert.deepEqual(out.problems.map((p) => p.rule), ['footnote-missing']);
});
