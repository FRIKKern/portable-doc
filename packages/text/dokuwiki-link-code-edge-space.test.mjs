// toDokuWiki writes a space at the edge of a link's words beside the [[ ]], as import trims the words in it,
// and keeps a space at the edge of inline code inside ''%% %%'', which import reads as written. So a, then a
// link or code " b ", then c reads back as a b c, not abc.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromDokuWiki } from './dokuwiki-import.js';
import { toDokuWiki } from './dokuwiki.js';

const para = (...inner) => ({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'a' }, ...inner, { type: 'text', value: 'c' }] }] });
const readBack = (doc) => fromDokuWiki(toDokuWiki(doc)).doc.blocks[0].content;
const words = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : words(n.children ?? []))).join('');
const link = (href, value) => ({ type: 'link', href, children: [{ type: 'text', value }] });

test("a web link's edge spaces are written beside it and read back", () => {
  const doc = para(link('https://e.com/', ' b '));
  assert.equal(toDokuWiki(doc), 'a [[https://e.com/|b]] c\n');
  assert.deepEqual(readBack(doc), [
    { type: 'text', value: 'a ' },
    { type: 'link', href: 'https://e.com/', children: [{ type: 'text', value: 'b' }] },
    { type: 'text', value: ' c' },
  ]);
});

test("a doc link's edge spaces and a link mark's edge spaces stay too", () => {
  assert.equal(words(readBack(para(link('./ns/page.json', ' b ')))), 'a b c');
  assert.equal(words(readBack(para({ type: 'text', value: ' b ', marks: [{ type: 'link', attrs: { href: 'https://e.com/' } }] }))), 'a b c');
  assert.equal(words(readBack(para(link('https://e.com/', 'b ')))), 'ab c');
  assert.equal(words(readBack(para(link('https://e.com/', ' b')))), 'a bc');
});

test('a link in a mark keeps its edge spaces outside the mark', () => {
  const doc = para({ type: 'strong', children: [link('https://e.com/', ' b ')] });
  assert.equal(toDokuWiki(doc), 'a **[[https://e.com/|b]]** c\n');
  assert.equal(words(readBack(doc)), 'a b c');
});

test('inline code keeps the space at either edge', () => {
  const doc = para({ type: 'code', value: ' b ' });
  assert.equal(toDokuWiki(doc), "a''%% b %%''c\n");
  assert.deepEqual(readBack(doc), [{ type: 'text', value: 'a' }, { type: 'code', value: ' b ' }, { type: 'text', value: 'c' }]);
  assert.deepEqual(readBack(para({ type: 'text', value: ' b', marks: ['code'] }))[1], { type: 'code', value: ' b' });
  assert.deepEqual(readBack(para({ type: 'code', value: 'b%% ' }))[1], { type: 'code', value: 'b%% ' });
});

test('words without edge spaces are written as before', () => {
  assert.equal(toDokuWiki(para(link('https://e.com/', 'b'))), 'a[[https://e.com/|b]]c\n');
  assert.equal(toDokuWiki(para({ type: 'code', value: 'b' })), "a''%%b%%''c\n");
  assert.equal(toDokuWiki(para({ type: 'code', value: '  ' })), 'a c\n');
  assert.equal(toDokuWiki(para(link('https://e.com/', ' '))), 'a[[https://e.com/]]c\n');
});

// Import reads \\ before a space as a line break, even in code: the literal span ends after such a \\.
const codeBack = (value) => readBack(para({ type: 'code', value }))[1];

test('inline code keeps a \\\\ before a space, at the edge or inside', () => {
  assert.equal(toDokuWiki(para({ type: 'code', value: 'b\\\\ ' })), "a''%%b\\\\%%%% %%''c\n");
  for (const value of ['b\\\\ ', ' b\\\\ ', '\\\\ b', 'b\\\\ x', 'b\\\\\\ ', '\\\\\\\\ ', ' \\\\ ', 'b%%\\\\ ', ' b%%\\\\ x ']) {
    assert.deepEqual(codeBack(value), { type: 'code', value }, JSON.stringify(value));
  }
  assert.deepEqual(codeBack('b\\\\\t'), { type: 'code', value: 'b\\\\ ' });
  assert.deepEqual(codeBack('b\\\\'), { type: 'code', value: 'b\\\\' });
});
