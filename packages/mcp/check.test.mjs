// The check tool gives one ok and the validate, lint and in-doc link rows portable-doc check --json gives for one file.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { RUN } from '../cli/commands/check.js';
import { TOOLS, callTool } from './tools.js';

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

const text = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [text(words)] });
const wiki = (target, words) => ({ type: 'wikilink', target, children: [text(words)] });
const para = (...content) => ({ type: 'paragraph', content });

// A heading jump (h1 then h3), a #missing link and a [[Nowhere]] wikilink; the other links reach the doc itself.
const doc = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 1, text: 'Guide' },
    { type: 'heading', level: 3, text: 'Deep part' },
    para(text('See '), link('#missing', 'the missing part'), text(' and '), link('#deep-part', 'the deep part'), text('.')),
    para(text('Read '), wiki('Nowhere', 'the other page'), text(', '), wiki('Guide#deep part', 'this part'), text(' and '), wiki('#guide', 'the top'), text('.')),
    para(link('https://example.com/a', 'the example site'), text(' and '), link('./other.json', 'the other doc'), text(' are not judged.')),
  ],
};

const reply = async (args) => (await callTool({}, 'check', args)).structuredContent;
const pick = ({ check, rule, path }) => ({ check, rule, path });

test('check is listed after relink, local, read-only and idempotent', () => {
  const at = TOOLS.findIndex((t) => t.name === 'relink');
  const tool = TOOLS[at + 1];
  assert.equal(tool.name, 'check');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
});

test('a heading jump, a #missing link and a [[Nowhere]] wikilink give ok false and three rows', async () => {
  const out = await reply({ doc });
  assert.equal(out.ok, false);
  assert.deepEqual(out.counts, { validate: 0, lint: 1, links: 2 });
  assert.equal(out.links, 'this doc only');
  assert.deepEqual(out.problems.map(pick), [
    { check: 'lint', rule: 'heading-jump', path: '/blocks/1' },
    { check: 'links', rule: 'missing', path: '/blocks/2' },
    { check: 'links', rule: 'missing', path: '/blocks/3' },
  ]);
  assert.equal(out.problems[2].message, '[[Nowhere]] is not there');
  // The rows portable-doc check --json prints for the same file, without its file key: the CLI judges #anchors, not wikilinks.
  const cli = ['validate', 'lint', 'links'].flatMap((check) => RUN[check]('doc.json', doc, { ignore: new Set(), maxWords: 150 }).map((p) => ({ check, rule: p.rule, path: p.path, message: p.message })));
  assert.deepEqual(out.problems.slice(0, 2), cli.filter((p) => p.path !== '/blocks/4'));
});

test('a clean doc gives ok true and zero counts', async () => {
  const clean = { title: 'Guide', blocks: [doc.blocks[0], para(link('#guide', 'the top'), text(' and '), wiki('Guide', 'this page'))] };
  assert.deepEqual(await reply({ doc: clean }), { ok: true, counts: { validate: 0, lint: 0, links: 0 }, problems: [], links: 'this doc only' });
});

test('skip lint drops the lint row and counts lint null', async () => {
  const out = await reply({ doc, skip: ['lint'] });
  assert.deepEqual(out.counts, { validate: 0, lint: null, links: 2 });
  assert.ok(out.problems.every((p) => p.check === 'links'));
  await assert.rejects(callTool({}, 'check', { doc, skip: ['lint'], ignore: ['heading-jump'] }), invalid(/cannot go with skip lint/));
  await assert.rejects(callTool({}, 'check', { doc, skip: ['spelling'] }), invalid(/validate, lint, links/));
  await assert.rejects(callTool({}, 'check', { doc, skip: ['validate', 'lint', 'links'] }), invalid(/no check to run/));
});

test('ignore leaves a lint rule out, as the lint tool takes it', async () => {
  const out = await reply({ doc, ignore: ['heading-jump'] });
  assert.equal(out.counts.lint, 0);
});

test('a broken doc gives only validate rows and says lint and links did not run', async () => {
  const broken = { blocks: [{ type: 'nope' }, para(link('#missing', 'the missing part'))] };
  const out = await reply({ doc: broken });
  assert.equal(out.ok, false);
  assert.deepEqual(out.counts, { validate: out.problems.length, lint: null, links: null });
  assert.ok(out.problems.length > 0 && out.problems.every((p) => p.check === 'validate'));
  assert.equal(out.problems[0].rule, 'unknown_block_type');
  assert.match(out.skipped, /does not validate/);
});

test('fix: true gives the fixed doc and its fixed rows first, then checks the fixed doc', async () => {
  const out = await reply({ doc, fix: true });
  assert.deepEqual(Object.keys(out).slice(0, 2), ['doc', 'fixed']);
  assert.deepEqual(out.fixed, [{ rule: 'heading-jump', path: '/blocks/1', before: 'h3', after: 'h2' }]);
  assert.equal(out.doc.blocks[1].level, 2);
  assert.equal(doc.blocks[1].level, 3, 'the doc sent is not changed');
  assert.deepEqual(out.counts, { validate: 0, lint: 0, links: 2 });
});
