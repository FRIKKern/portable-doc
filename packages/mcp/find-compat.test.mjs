import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const para = (value, id) => ({ ...(id ? { id } : {}), type: 'paragraph', content: [{ type: 'text', value }] });
const found = async (doc, text) => (await callTool({}, 'find', { doc, text })).structuredContent.matches;

test('file finds the ﬁle list, and the snippet keeps the ligature', async () => {
  const doc = { blocks: [para('the ﬁle list', 'files'), para('Tea')] };
  assert.deepEqual(await found(doc, 'file'), [{ id: 'files', type: 'paragraph', path: '/blocks/0', snippet: 'the ﬁle list', section: null }]);
  assert.deepEqual((await found({ blocks: [para('a ﬂat ﬀort', 'f')] }, 'flat effort')).map((m) => m.id), ['f']);
});

test('ABC finds fullwidth ＡＢＣ, and x2 finds a superscript two', async () => {
  const doc = { blocks: [para('ＡＢＣ rows', 'wide'), para('x² grows', 'sq')] };
  assert.deepEqual((await found(doc, 'ABC')).map((m) => m.snippet), ['ＡＢＣ rows']);
  assert.deepEqual((await found(doc, 'x2')).map((m) => m.id), ['sq']);
});

test('one two finds words held by a no-break or thin space', async () => {
  const doc = { blocks: [para('one two', 'nbsp'), para('one two', 'thin'), para('onetwo')] };
  assert.deepEqual((await found(doc, 'one two')).map((m) => m.id), ['nbsp', 'thin']);
});

test('café still finds Cafe', async () => {
  const doc = { blocks: [para('Cafe on the corner', 'cafe')] };
  assert.deepEqual((await found(doc, 'café')).map((m) => m.id), ['cafe']);
});

test('a long block is cut around a hit on a ligature, in its own text', async () => {
  const doc = { blocks: [para(`${'a'.repeat(100)} ﬁle ${'b'.repeat(100)}`)] };
  assert.equal((await found(doc, 'file'))[0].snippet, `${'a'.repeat(37)} ﬁle ${'b'.repeat(38)}`);
});
