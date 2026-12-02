// The playground's Replace row: replaceIn rewrites words as portable-doc replace does (the same places()
// walk and rewrite), ids, addresses and code left alone, Replace one match or all, and refuses a bad regex.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from '../packages/mcp/tools.js';
import { MAX_REPLACEMENTS, replaceIn } from './playground/find.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...content) => ({ type: 'paragraph', content });
const doc = {
  title: 'Notes',
  blocks: [
    { id: 'gh', type: 'heading', level: 1, content: [text('Github notes')] },
    para(text('Push to Github, then '), { type: 'link', href: 'https://example.com/Github', children: [text('the repo')] }, text(' and run '), { type: 'code', value: 'git push Github' }),
  ],
};

test('Github becomes GitHub in the heading and paragraph only, the same doc portable-doc replace gives', async () => {
  const before = structuredClone(doc);
  const got = replaceIn(doc, 'Github', 'GitHub', { matchCase: true, all: true });
  assert.equal(got.error, undefined);
  assert.equal(got.replaced, 2);
  assert.equal(got.split, 0);
  assert.equal(got.stopped, false);
  assert.deepEqual(got.doc.blocks[0], { id: 'gh', type: 'heading', level: 1, content: [text('GitHub notes')] });
  const [lead, link, , code] = got.doc.blocks[1].content;
  assert.deepEqual(lead, text('Push to GitHub, then '));
  assert.equal(link.href, 'https://example.com/Github');
  assert.deepEqual(code, { type: 'code', value: 'git push Github' });
  assert.deepEqual(doc, before, 'the doc passed in is not changed');
  const tool = (await callTool({}, 'replace', { doc, old: 'Github', new: 'GitHub' })).structuredContent;
  assert.deepEqual(got.doc, tool.doc);
  assert.equal(got.replaced, tool.count);
});

test('Replace changes the first match only; Replace all every one', () => {
  const blocks = [para(text('cat and cat')), para(text('cat'))];
  assert.deepEqual(replaceIn(blocks, 'cat', 'dog').doc, [para(text('dog and cat')), para(text('cat'))]);
  assert.deepEqual(replaceIn(blocks, 'cat', 'dog', { all: true }).doc, [para(text('dog and dog')), para(text('dog'))]);
});

test('Whole word leaves catalog alone, Match case leaves Cat alone', () => {
  const blocks = [para(text('Cat, cat and catalog'))];
  assert.equal(replaceIn(blocks, 'cat', 'dog', { matchCase: false, word: true, all: true }).doc[0].content[0].value, 'dog, dog and catalog');
  assert.equal(replaceIn(blocks, 'cat', 'dog', { all: true }).doc[0].content[0].value, 'Cat, dog and dogalog');
  assert.equal(replaceIn(blocks, 'cat', 'dog', { word: true, all: true }).doc[0].content[0].value, 'Cat, dog and catalog');
});

test('Regex fills in $1 and $<name>, as portable-doc replace --regex does', () => {
  const blocks = [para(text('Use v2.x or v3.x'))];
  assert.equal(replaceIn(blocks, 'v(\\d+)\\.x', 'v$1.0', { regex: true, all: true }).doc[0].content[0].value, 'Use v2.0 or v3.0');
  assert.equal(replaceIn(blocks, 'v(?<major>\\d+)\\.x', '[$<major>]', { regex: true }).doc[0].content[0].value, 'Use [2] or v3.x');
});

test('a bad regex, one that matches empty text, or Whole word with Regex changes nothing and says why', () => {
  const blocks = [para(text('Use v2.x'))];
  const bad = replaceIn(blocks, 'v(2', 'x', { regex: true, all: true });
  assert.equal(bad.doc, undefined);
  assert.match(bad.error, /not a regular expression: .+/);
  assert.match(replaceIn(blocks, 'a*', 'x', { regex: true }).error, /matches empty text/);
  assert.match(replaceIn(blocks, 'v2', 'x', { regex: true, word: true }).error, /Whole word cannot go with Regex/);
  assert.match(replaceIn(blocks, '', 'x').error, /words to replace/);
});

test('a phrase split across bold and plain is counted, not changed', () => {
  const blocks = [para(text('Git', ['strong']), text('hub rocks'))];
  const got = replaceIn(blocks, 'Github', 'GitHub', { matchCase: false, all: true });
  assert.equal(got.replaced, 0);
  assert.equal(got.split, 1);
  assert.deepEqual(got.doc, blocks);
});

test(`Replace all stops at ${MAX_REPLACEMENTS} and says so`, () => {
  const blocks = [para(text('a '.repeat(MAX_REPLACEMENTS + 5)))];
  const got = replaceIn(blocks, 'a', 'b', { all: true });
  assert.equal(got.replaced, MAX_REPLACEMENTS);
  assert.equal(got.stopped, true);
  const value = got.doc[0].content[0].value;
  assert.equal(value.split('b').length - 1, MAX_REPLACEMENTS);
  assert.equal(value.split('a').length - 1, 5);
});
