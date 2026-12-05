import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { RULES } from '../cli/lint-core.js';
import { ruleInfo } from '../cli/lint-explain.js';
import { TOOLS, callTool } from './tools.js';

const doc = {
  blocks: [
    { type: 'paragraph', content: [{ type: 'text', value: Array.from({ length: 200 }, (_, i) => `word${i}${i % 10 === 9 ? '.' : ''}`).join(' ') }] },
    { type: 'image', src: '/img/harbour.jpg', alt: 'IMG_1.jpg' },
  ],
};
const rules = async (args) => (await callTool({}, 'lint', { doc, ...args })).structuredContent.problems.map((p) => [p.rule, p.path]);
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

// Each rule is checked on its own, with no count of them, so two changes that each add a rule do not clash here.
test('each rule says what it flags and the lint description names it, and lint takes doc or docs, ignore, only, max_words, max_sentence_words, terms, heading_case, fix, fix_footnotes, config, profile, suggest_config and max', () => {
  const tool = TOOLS.find((t) => t.name === 'lint');
  assert.ok(RULES.length > 0, 'no rules');
  assert.equal(new Set(RULES).size, RULES.length, 'a rule is listed twice');
  for (const rule of RULES) {
    // Named as a whole name: link-vague is not named by link-vague-ish, nor link by link-vague.
    assert.match(tool.description, new RegExp(`(^|[^a-z-])${rule}([^a-z-]|$)`), `the lint description does not name ${rule}`);
    let info;
    try {
      info = ruleInfo(rule);
    } catch (error) {
      assert.fail(`${rule} has no row in lint --rules and --explain (lint-explain.js): ${error.message}`);
    }
    for (const key of ['short', 'help']) assert.ok(typeof info[key] === 'string' && info[key].trim().length > 0, `${rule} has no ${key}: it does not say what it flags`);
  }
  assert.deepEqual(Object.keys(tool.inputSchema.properties), ['doc', 'docs', 'ignore', 'only', 'max_words', 'max_sentence_words', 'terms', 'heading_case', 'fix', 'fix_footnotes', 'config', 'profile', 'suggest_config', 'max']);
  assert.deepEqual(tool.inputSchema.properties.ignore.items.enum, RULES);
  assert.equal(tool.inputSchema.properties.max_words.minimum, 20);
});

test('a 200-word paragraph and an alt that is a file name give long-paragraph and alt-filename', async () => {
  assert.deepEqual(await rules({}), [['long-paragraph', '/blocks/0'], ['alt-filename', '/blocks/1']]);
});

test('ignore leaves the named rules out', async () => {
  assert.deepEqual(await rules({ ignore: ['long-paragraph'] }), [['alt-filename', '/blocks/1']]);
  assert.deepEqual(await rules({ ignore: ['long-paragraph', 'alt-filename'] }), []);
  assert.deepEqual(await rules({ ignore: [] }), await rules({}));
});

test('max_words sets the long-paragraph limit', async () => {
  assert.deepEqual(await rules({ max_words: 300 }), [['alt-filename', '/blocks/1']]);
  assert.deepEqual(await rules({ max_words: 200 }), [['alt-filename', '/blocks/1']]);
  assert.deepEqual(await rules({ max_words: 199 }), [['long-paragraph', '/blocks/0'], ['alt-filename', '/blocks/1']]);
});

test('an unknown rule in ignore, or a max_words that is not a whole number from 20, is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'lint', { doc, ignore: ['long-paragraf'] }), invalid(/unknown rule "long-paragraf" in ignore; the rules: heading-jump, .*alt-long, terms\. Did you mean long-paragraph\?$/));
  await assert.rejects(callTool({}, 'lint', { doc, ignore: ['zzzzzzzz'] }), invalid(/unknown rule "zzzzzzzz" in ignore; the rules: [a-z, -]+$/));
  await assert.rejects(callTool({}, 'lint', { doc, ignore: 'long-paragraph' }), invalid(/ignore must be an array of rule names/));
  await assert.rejects(callTool({}, 'lint', { doc, ignore: [1] }), invalid(/ignore must hold rule names/));
  for (const max_words of [5, 19, 20.5, '150', null]) {
    await assert.rejects(callTool({}, 'lint', { doc, max_words }), invalid(/max_words must be a whole number from 20$/), String(max_words));
  }
});

test('a link that says click here, a table with no head row and alt text over 150 characters give link-vague, table-head and alt-long', async () => {
  const reader = {
    blocks: [
      { type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/tides', children: [{ type: 'text', value: 'Click here' }] }] },
      { type: 'table', rows: [['Tide', 'Time'], ['High', '06:12']] },
      { type: 'image', src: '/img/harbour.jpg', alt: 'a'.repeat(151) },
    ],
  };
  const got = (await callTool({}, 'lint', { doc: reader })).structuredContent.problems;
  assert.deepEqual(got.map((p) => [p.rule, p.path]), [['link-vague', '/blocks/0'], ['table-head', '/blocks/1'], ['alt-long', '/blocks/2']]);
  for (const p of got) assert.match(p.message, /; (give it|keep what)/, p.rule);
  const quiet = (await callTool({}, 'lint', { doc: reader, ignore: ['link-vague', 'table-head'] })).structuredContent.problems;
  assert.deepEqual(quiet.map((p) => p.rule), ['alt-long']);
});

test('terms flags a word the team replaces, fix: true puts its word in with the marks kept, and a bad list is InvalidParams', async () => {
  const mail = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'e-mail', marks: [{ type: 'bold' }] }] }, { type: 'code', lang: 'text', value: 'e-mail' }] };
  const terms = { 'e-mail': 'email' };
  const got = (await callTool({}, 'lint', { doc: mail, terms })).structuredContent.problems;
  assert.deepEqual(got.map((p) => [p.rule, p.path]), [['terms', '/blocks/0']]);
  const fixed = (await callTool({}, 'lint', { doc: mail, terms, fix: true })).structuredContent;
  assert.deepEqual(fixed.fixed, [{ rule: 'terms', path: '/blocks/0', before: 'e-mail', after: 'email' }]);
  assert.deepEqual(fixed.doc.blocks[0].content[0], { type: 'text', value: 'email', marks: [{ type: 'bold' }] });
  assert.equal(fixed.doc.blocks[1].value, 'e-mail');
  await assert.rejects(callTool({}, 'lint', { doc: mail, terms: { email: 'email' } }), invalid(/terms gives "email" itself$/));
});
