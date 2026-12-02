import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { fixDoc } from '../cli/lint-fix.js';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const heading = (level, value) => ({ type: 'heading', level, content: text(value) });
const para = (value) => ({ type: 'paragraph', content: text(value) });
const empty = { type: 'paragraph', content: [] };
const doc = {
  blocks: [
    heading(2, 'Tides'),
    heading(4, 'Spring tides'),
    { type: 'callout', tone: 'info', content: text('Fuel'), slots: { body: [para('The dock opens at six.'), empty] } },
  ],
};
const sent = structuredClone(doc);
const lintFix = async (args) => (await callTool({}, 'lint', { doc, fix: true, ...args })).structuredContent;
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('fix: true lowers the h4 under an h2 and removes the empty nested paragraph, with one row per fix and no problems left', async () => {
  const out = await lintFix({});
  assert.deepEqual(out.fixed, [
    { rule: 'heading-jump', path: '/blocks/1', before: 'h4', after: 'h3' },
    { rule: 'empty-paragraph', path: '/blocks/2/slots/body/1', before: 'empty paragraph', after: null },
  ]);
  assert.deepEqual(out.problems, []);
  assert.equal(out.valid, true);
  assert.deepEqual(out.doc.blocks[1], heading(3, 'Spring tides'));
  assert.deepEqual(out.doc.blocks[2].slots.body, [para('The dock opens at six.')]);
  // The same doc portable-doc lint --fix writes, and the doc sent is left as it was.
  assert.deepEqual(out.doc.blocks, fixDoc(structuredClone(doc.blocks)).blocks);
  assert.deepEqual(doc, sent);
  // A blocks array comes back as a blocks array.
  assert.deepEqual((await lintFix({ doc: doc.blocks })).doc, out.doc.blocks);
});

test('ignore heading-jump leaves the heading as it is; only empty-paragraph does the same', async () => {
  for (const args of [{ ignore: ['heading-jump'] }, { only: ['empty-paragraph'] }]) {
    const out = await lintFix(args);
    assert.deepEqual(out.doc.blocks[1], heading(4, 'Spring tides'), JSON.stringify(args));
    assert.deepEqual(out.fixed.map((f) => f.rule), ['empty-paragraph']);
    assert.deepEqual(out.problems, []);
  }
  const headings = await lintFix({ only: ['heading-jump'] });
  assert.deepEqual(headings.fixed.map((f) => f.rule), ['heading-jump']);
  assert.equal(headings.doc.blocks[2].slots.body.length, 2);
});

test('what fix cannot fix is left in problems; a clean doc comes back with no fixes', async () => {
  const out = await lintFix({ doc: { blocks: [heading(1, 'Harbour'), heading(3, 'Tides'), { type: 'image', src: '/img/harbour.jpg' }] } });
  assert.deepEqual(out.fixed.map((f) => [f.rule, f.before, f.after]), [['heading-jump', 'h3', 'h2']]);
  assert.deepEqual(out.problems.map((p) => [p.rule, p.path]), [['image-alt', '/blocks/2']]);
  const clean = { blocks: [heading(2, 'Tides'), para('High water at noon.')] };
  assert.deepEqual(await lintFix({ doc: clean }), { doc: clean, fixed: [], problems: [], valid: true });
});

test('a doc the validator refuses comes back as sent, with the reason and its errors', async () => {
  const broken = { blocks: [heading(2, 'Tides'), heading(4, 'Spring tides'), { type: 'not-a-block' }] };
  const out = await lintFix({ doc: broken });
  assert.deepEqual(out.doc, broken);
  assert.deepEqual(out.fixed, []);
  assert.equal(out.valid, false);
  assert.match(out.reason, /does not validate/);
  assert.ok(out.errors.length > 0);
});

test('fix that is not true or false, or only with ignore, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'lint', { doc, fix: 'yes' }), invalid(/fix must be true or false/));
  await assert.rejects(callTool({}, 'lint', { doc, only: ['image-alt'], ignore: ['image-alt'] }), invalid(/give only or ignore, not both/));
  await assert.rejects(callTool({}, 'lint', { doc, only: ['heading-jumps'] }), invalid(/unknown rule "heading-jumps" in only.*Did you mean heading-jump\?/));
  // fix: false is the plain report.
  assert.deepEqual(Object.keys((await callTool({}, 'lint', { doc, fix: false })).structuredContent), ['problems']);
});
