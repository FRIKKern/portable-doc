// A web address in Jira text with a character after it that toJira writes as a reference (a
// backslash as &#92;, the ( of an icon as &#40;) reads back from fromJira as that character, not
// as part of the address: the address ends before a numeric reference, on both sides.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromJira, toJira, toPlainText } from './index.js';

const para = (value) => [{ type: 'paragraph', content: [{ type: 'text', value }] }];
const back = (value) => fromJira(toJira(para(value))).doc.blocks;
const hrefs = (blocks) => blocks[0].content.filter((n) => n.type === 'link').map((n) => n.href);

test('a backslash right after an address reads back as a backslash, the link without it', () => {
  const blocks = back('see https://a.example/b\\ now');
  assert.equal(toPlainText(blocks).trim(), 'see https://a.example/b\\ now');
  assert.deepEqual(hrefs(blocks), ['https://a.example/b']);
});

test('an icon right after an address reads back as its words', () => {
  const blocks = back('https://a.example/b(i) and (on)');
  assert.equal(toPlainText(blocks).trim(), 'https://a.example/b(i) and (on)');
  assert.deepEqual(hrefs(blocks), ['https://a.example/b']);
});

test('a reference written as words after an address reads back as those words', () => {
  for (const s of ['https://a.example/b&#92;c', 'https://a.example/b&#x41;', 'https://a.example/b&#38;']) {
    const blocks = back(s);
    assert.equal(toPlainText(blocks).trim(), s, s);
    assert.deepEqual(hrefs(blocks), ['https://a.example/b'], s);
  }
});

test('an address with & in its query, or an &amp; in it, is written and read as before', () => {
  assert.equal(toJira(para('https://a.example/?x=1&y=2 ok')), 'https://a.example/?x=1&y=2 ok\n');
  assert.deepEqual(hrefs(back('https://a.example/?x=1&y=2 ok')), ['https://a.example/?x=1&y=2']);
  assert.deepEqual(hrefs(fromJira('https://a.example/b&amp;c').doc.blocks), ['https://a.example/b&amp;c']);
});

test('fromJira ends a bare address before a numeric reference', () => {
  const blocks = fromJira('go https://a.example/b&#92; now').doc.blocks;
  assert.deepEqual(hrefs(blocks), ['https://a.example/b']);
  assert.equal(toPlainText(blocks).trim(), 'go https://a.example/b\\ now');
});

test('a long run of backslashes after an address reads back whole', () => {
  const s = `https://a.example/b${'\\'.repeat(5_000)}`;
  const blocks = back(s);
  assert.deepEqual(hrefs(blocks), ['https://a.example/b']);
  assert.equal(toPlainText(blocks).trim(), s);
});
