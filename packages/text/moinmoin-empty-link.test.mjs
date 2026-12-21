// A link with no words in MoinMoin: written [[address]], which MoinMoin shows as the address, so the
// address is kept. It was written as its (empty) words, and the link was gone from the page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMoinMoin } from './moinmoin-import.js';
import { toMoinMoin } from './writers/moinmoin.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const href = (h) => [{ type: 'link', attrs: { href: h } }];
const U = 'https://a.example/page';

test('a link mark on empty words is written as [[address]] and read back with its address', () => {
  const out = toMoinMoin([p(t('see '), t('', href(U)), t(' here'))]);
  assert.match(out, /see \[\[https:\/\/a\.example\/page\]\] here/);
  const read = JSON.stringify(fromMoinMoin(out).doc.blocks);
  assert.ok(read.includes(U), `the address is read back: ${read}`);
});

test('a link node with no children is written as [[address]]', () => {
  const out = toMoinMoin([p(t('see '), { type: 'link', href: U, children: [] })]);
  assert.match(out, /see \[\[https:\/\/a\.example\/page\]\]/);
});

test('a link on blank words keeps its spaces before the address', () => {
  assert.match(toMoinMoin([p(t('a'), t(' ', href(U)), t('b'))]), /a \[\[https:\/\/a\.example\/page\]\]b/);
});

test('an unsafe link with no words still writes nothing', () => {
  const out = toMoinMoin([p(t('x '), t('', href('javascript:alert(1)')))]);
  assert.doesNotMatch(out, /javascript|\[\[/);
});

test('a link with words is written as before', () => {
  assert.match(toMoinMoin([p(t('words', href(U)))]), /\[\[https:\/\/a\.example\/page\|words\]\]/);
});
