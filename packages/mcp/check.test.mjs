import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { CHECKS, RUN } from '../cli/commands/check.js';
import { TOOLS, callTool } from './tools.js';

const text = (value) => ({ type: 'text', value });
const heading = (level, value) => ({ type: 'heading', level, content: [text(value)] });
const link = (href, words) => ({ type: 'link', href, children: [text(words)] });
const wiki = (target) => ({ type: 'wikilink', target, children: [text(target)] });
const para = (...content) => ({ type: 'paragraph', content });

// A heading jump (lint), a #missing link and a [[Nowhere]] wikilink (links).
const doc = {
  blocks: [
    heading(2, 'Tides'),
    heading(4, 'Spring tides'),
    para(text('Read '), link('#missing', 'the missing part'), text(' first.')),
    para(text('See '), wiki('Nowhere'), text(' too.')),
  ],
};
const clean = {
  title: 'Harbour notes',
  blocks: [
    heading(2, 'Tides'),
    heading(3, 'Spring tides'),
    para(text('Back to '), link('#tides', 'the tide table'), text(' and '), wiki('Spring tides'), text('.')),
    para(text('See '), wiki('Harbour notes#tides'), text(' and '), link('https://example.com/fuel', 'the fuel dock'), text('.')),
  ],
};

const check = async (args) => {
  const reply = await callTool({}, 'check', args);
  assert.equal(reply.isError, undefined);
  return reply.structuredContent;
};
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};
const key = (p) => [p.check, p.rule, p.path];

test('check is listed, local, read-only and idempotent, and takes doc', () => {
  const tool = TOOLS.find((t) => t.name === 'check');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc']);
  assert.deepEqual(tool.inputSchema.properties.skip.items.enum, CHECKS);
});

test('a heading jump, a #missing link and a [[Nowhere]] wikilink give ok false and three rows, as portable-doc check --json', async () => {
  const out = await check({ doc });
  assert.equal(out.ok, false);
  assert.deepEqual(out.counts, { validate: 0, lint: 1, links: 2 });
  assert.equal(out.links, 'this doc only');
  assert.deepEqual(out.problems.map(key), [
    ['lint', 'heading-jump', '/blocks/1'],
    ['links', 'missing', '/blocks/2'],
    ['links', 'missing', '/blocks/3'],
  ]);
  assert.match(out.problems[2].message, /\[\[Nowhere\]\] is not there/);
  // The CLI's own checks on the same doc give the same rows; it lists no wikilinks, so [[Nowhere]] is the MCP's alone.
  const o = { ignore: new Set(), maxWords: 150, terms: undefined };
  const cli = CHECKS.flatMap((c) => RUN[c]('doc.json', doc, o).map((p) => ({ check: c, ...p })));
  assert.deepEqual(out.problems.slice(0, 2), cli.map(({ check, rule, path, message }) => ({ check, rule, path, message })));
});

test('a clean doc gives ok true and zero counts; own anchors, the title and web addresses pass', async () => {
  assert.deepEqual(await check({ doc: clean }), { ok: true, counts: { validate: 0, lint: 0, links: 0 }, problems: [], links: 'this doc only' });
  assert.equal((await check({ doc: clean.blocks.slice(0, 3) })).ok, true, 'a blocks array, no title needed');
});

test('skip lint drops the lint row and its count', async () => {
  const out = await check({ doc, skip: ['lint'] });
  assert.deepEqual(out.counts, { validate: 0, links: 2 });
  assert.ok(out.problems.every((p) => p.check !== 'lint'));
  const lintOnly = await check({ doc, skip: ['validate', 'links'] });
  assert.deepEqual(lintOnly.problems.map(key), [['lint', 'heading-jump', '/blocks/1']]);
  assert.equal(lintOnly.links, undefined);
});

test('a broken doc gives only validate rows and says lint and links were skipped', async () => {
  const broken = { blocks: [{ type: 'nope' }, para(link('#missing', 'gone'))] };
  const out = await check({ doc: broken });
  assert.equal(out.ok, false);
  assert.ok(out.problems.length > 0);
  assert.ok(out.problems.every((p) => p.check === 'validate'));
  assert.deepEqual(Object.keys(out.counts), ['validate']);
  assert.deepEqual(Object.keys(out.skipped), ['lint', 'links']);
  assert.match(out.skipped.lint, /does not validate/);
  assert.equal((await check({ doc: 'x' })).problems[0].check, 'validate');
});

test('fix: true gives the fixed doc and its fix rows first, then what is left', async () => {
  const out = await check({ doc, fix: true });
  assert.deepEqual(Object.keys(out).slice(0, 2), ['doc', 'fixed']);
  assert.equal(out.doc.blocks[1].level, 3);
  assert.deepEqual(out.fixed.map((f) => [f.rule, f.path]), [['heading-jump', '/blocks/1']]);
  assert.deepEqual(out.problems.map(key), [
    ['links', 'missing', '/blocks/2'],
    ['links', 'missing', '/blocks/3'],
  ]);
  assert.equal(doc.blocks[1].level, 4, 'the doc sent is not changed');
});

test('ignore sets lint as the lint tool does', async () => {
  const out = await check({ doc, ignore: ['heading-jump'] });
  assert.equal(out.counts.lint, 0);
});

test('a wrong skip or lint option is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'check', { doc, skip: ['nope'] }), invalid(/unknown check "nope" in skip; the checks: validate, lint, links/));
  await assert.rejects(callTool({}, 'check', { doc, skip: 'lint' }), invalid(/skip must be an array/));
  await assert.rejects(callTool({}, 'check', { doc, skip: CHECKS }), invalid(/no check to run/));
  await assert.rejects(callTool({}, 'check', { doc, skip: ['lint'], ignore: ['heading-jump'] }), invalid(/ignore sets lint/));
  await assert.rejects(callTool({}, 'check', { doc, max_words: 3 }), invalid(/max_words/));
  await assert.rejects(callTool({}, 'check', { doc, ignore: ['nope'] }), invalid(/unknown rule/));
  await assert.rejects(callTool({}, 'check', { doc, fix: 'yes' }), invalid(/fix must be true or false/));
  await assert.rejects(callTool({}, 'check', { doc, extra: 1 }), invalid(/check takes no argument "extra"/));
});
