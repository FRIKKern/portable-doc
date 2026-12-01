import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const para = (value, id) => ({ ...(id ? { id } : {}), type: 'paragraph', content: [{ type: 'text', value }] });
const found = async (doc, text) => (await callTool({}, 'find', { doc, text })).structuredContent.matches;

test('file finds the ﬁle list, and the snippet keeps the ligature', async () => {
  const doc = { blocks: [para('the ﬁle list', 'files'), para('Tea')] };
  assert.deepEqual(await found(doc, 'file'), [{ id: 'files', type: 'paragraph', path: '/blocks/0', snippet: 'the ﬁle list', section: null }]);
  assert.deepEqual((await found({ blocks: [para('A ﬂat ﬀ', 'flat')] }, 'flat ff')).map((m) => m.id), ['flat']);
});

test('ABC finds fullwidth ＡＢＣ, and m2 finds m²', async () => {
  const doc = { blocks: [para('ＡＢＣ　ｌｉｓｔ', 'wide'), para('Room of 12 m²', 'room')] };
  assert.deepEqual((await found(doc, 'abc list')).map((m) => m.snippet), ['ＡＢＣ ｌｉｓｔ']);
  assert.deepEqual((await found(doc, 'm2')).map((m) => m.id), ['room']);
});

test('one two finds words held by a no-break or a thin space', async () => {
  const doc = { blocks: [para('one two', 'nbsp'), para('one two', 'thin'), para('onetwo')] };
  assert.deepEqual((await found(doc, 'one two')).map((m) => m.id), ['nbsp', 'thin']);
});

test('café still finds Cafe', async () => {
  assert.deepEqual((await found({ blocks: [para('Cafe', 'cafe')] }, 'café')).map((m) => m.id), ['cafe']);
});

test('a long block is cut around a hit whose ligature folds to two, in its own text', async () => {
  const doc = { blocks: [para(`${'a'.repeat(100)} ﬁle ${'b'.repeat(100)}`)] };
  assert.equal((await found(doc, 'file'))[0].snippet, `${'a'.repeat(37)} ﬁle ${'b'.repeat(38)}`);
});
