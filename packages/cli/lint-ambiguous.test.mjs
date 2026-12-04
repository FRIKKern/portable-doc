// SPDX-License-Identifier: Apache-2.0
// lint's link-ambiguous and heading-empty rules: in the CLI, MCP lint and check --sarif.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { RULES, lint, placeOf } from './lint-core.js';

// A temp folder with a .git in it, so no portable-doc.json above it counts.
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-ambiguous-')));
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

const text = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [text(words)] });
const para = (...content) => ({ type: 'paragraph', content });
const heading = (level, content) => ({ type: 'heading', level, content });

const twoGuides = { blocks: [para(text('Read '), link('guide.json', 'the guide')), para(text('Then '), link('tides.json', 'The  Guide'))] };
const emptyH2 = { blocks: [heading(2, [text('Tides')]), heading(2, [])] };
const rulesOf = (problems) => problems.map((p) => [p.rule, p.path]);

test('both rules are lint rules, before alt-long and terms', () => {
  assert.ok(RULES.includes('link-ambiguous'));
  assert.ok(RULES.includes('heading-empty'));
  assert.deepEqual(RULES.slice(-2), ['alt-long', 'terms']);
});

test('two "the guide" links to different docs give one link-ambiguous problem naming both addresses', () => {
  const got = lint(twoGuides.blocks);
  assert.deepEqual(rulesOf(got), [['link-ambiguous', '/blocks/1']]);
  assert.match(got[0].message, /tides\.json/);
  assert.match(got[0].message, /guide\.json/);
  assert.match(got[0].message, /\/blocks\/0/);
  // A third link with the same words is the same group: still one problem.
  assert.equal(lint([...twoGuides.blocks, para(link('fuel.json', 'the guide'))]).length, 1);
});

test('the same words to the same place give none, once an #anchor and a trailing slash are left off', () => {
  assert.deepEqual(lint([para(link('guide.json', 'the guide')), para(link('guide.json', 'the guide'))]), []);
  assert.deepEqual(lint([para(link('https://example.com/guide/', 'the guide')), para(link('https://example.com/guide#tides', 'the guide'))]), []);
  assert.equal(placeOf('https://example.com/guide/#a'), 'https://example.com/guide');
  assert.equal(placeOf('#tides'), '#tides');
  assert.equal(placeOf('/'), '/');
  // Different words to different places are fine; vague and empty words are link-vague's and link-words'.
  assert.deepEqual(lint([para(link('guide.json', 'the guide')), para(link('tides.json', 'the tide tables'))]), []);
  assert.deepEqual(rulesOf(lint([para(link('a.json', 'click here')), para(link('b.json', 'click here'))])), [['link-vague', '/blocks/0'], ['link-vague', '/blocks/1']]);
  // Two images with the same alt are not links a reader clicks (their shared alt is alt-repeated's).
  assert.deepEqual(lint([{ type: 'image', src: 'a.png', alt: 'The harbour' }, { type: 'image', src: 'b.png', alt: 'The harbour' }]).filter((p) => p.rule !== 'alt-repeated'), []);
});

test('an empty h2 gives heading-empty; one of only whitespace too', () => {
  const got = lint(emptyH2.blocks);
  assert.deepEqual(rulesOf(got), [['heading-empty', '/blocks/1']]);
  assert.match(got[0].message, /h2 heading has no words/);
  assert.deepEqual(rulesOf(lint([heading(2, [text('  ')])])), [['heading-empty', '/blocks/0']]);
  assert.deepEqual(lint([heading(2, [text('Tides')])]), []);
});

test('lint --ignore link-ambiguous drops it, and --only heading-empty keeps just that', async () => {
  const doc = JSON.stringify({ blocks: [...twoGuides.blocks, ...emptyH2.blocks] });
  const all = await call(['lint', '--json'], doc);
  assert.equal(all.status, 1, all.stderr);
  assert.deepEqual(rulesOf(JSON.parse(all.stdout)), [['link-ambiguous', '/blocks/1'], ['heading-empty', '/blocks/3']]);
  const ignored = await call(['lint', '--json', '--ignore', 'link-ambiguous'], doc);
  assert.deepEqual(rulesOf(JSON.parse(ignored.stdout)), [['heading-empty', '/blocks/3']]);
  const only = await call(['lint', '--json', '--only', 'heading-empty'], doc);
  assert.deepEqual(rulesOf(JSON.parse(only.stdout)), [['heading-empty', '/blocks/3']]);
});

test('MCP lint lists both rules and takes them in ignore', async () => {
  const doc = { blocks: [...twoGuides.blocks, ...emptyH2.blocks] };
  const got = (await callTool({}, 'lint', { doc })).structuredContent.problems;
  assert.deepEqual(rulesOf(got), [['link-ambiguous', '/blocks/1'], ['heading-empty', '/blocks/3']]);
  const quiet = (await callTool({}, 'lint', { doc, ignore: ['link-ambiguous'] })).structuredContent.problems;
  assert.deepEqual(rulesOf(quiet), [['heading-empty', '/blocks/3']]);
});

test('check --sarif names both rules and gives a result for each', async () => {
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ blocks: [...twoGuides.blocks, ...emptyH2.blocks] }, null, 2));
  const r = await call(['check', '--sarif', '--skip', 'links', 'docs']);
  assert.equal(r.status, 1, r.stderr);
  const [run] = JSON.parse(r.stdout).runs;
  const ids = run.tool.driver.rules.map((rule) => rule.id);
  for (const id of ['lint/link-ambiguous', 'lint/heading-empty']) {
    assert.ok(ids.includes(id), id);
    assert.ok(run.results.some((x) => x.ruleId === id), id);
  }
});
