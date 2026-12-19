import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toDokuWiki } from './dokuwiki.js';
import { fromDokuWiki } from './index.js';

const t = (value, ...marks) => (marks.length ? { type: 'text', value, marks } : { type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
const url = (href) => ({ type: 'link', href, children: [t(href)] });
const em = (...children) => ({ type: 'em', children });
const write = (...content) => toDokuWiki([para(...content)]);
const back = (...content) => fromDokuWiki(write(...content)).doc.blocks[0].content;

test('a bare address right before an italic or underline is written [[address]], so the mark reads back', () => {
  // https://a.b/c//x// is one address to DokuWiki: / and _ are address characters, so the italic was lost.
  assert.equal(write(t('see https://a.b/c'), t('x', 'em')), 'see [[https://a.b/c]]//x//\n');
  assert.deepEqual(back(t('see https://a.b/c'), t('x', 'em')), [t('see '), url('https://a.b/c'), em(t('x'))]);
  assert.deepEqual(back(t('https://a.b/'), em(t('x')), t(' after')), [url('https://a.b/'), em(t('x')), t(' after')]);
  assert.deepEqual(back(t('https://a.b/c'), t('z', 'underline')), [url('https://a.b/c'), { type: 'underline', children: [t('z')] }]);
  // Any character an address goes on through, as the next node's plain words: ( ~ ^ \ and a lone % or *.
  for (const next of ['(x)', '~y', '^z', '\\w', '%q', '*q', 'a', '/b']) {
    assert.deepEqual(back(t('see https://a.b/c'), t(next)), [t('see '), url('https://a.b/c'), t(next)], next);
    assert.deepEqual(back(t('https://a.b/c', 'em'), t(next)), [em(url('https://a.b/c')), t(next)], next);
  }
  // Code opens with '', which no address holds: as written.
  assert.equal(write(t('https://a.b/c'), { type: 'code', value: 'k' }), "https://a.b/c''%%k%%''\n");
});

test('an address at the end of an italic with words after it is written [[address]], so the italic ends there', () => {
  assert.equal(write(t('a'), t('https://a.b/c', 'em'), t('b')), 'a//[[https://a.b/c]]//b\n');
  assert.deepEqual(back(t('a'), t('https://a.b/c', 'em'), t('b')), [t('a'), em(url('https://a.b/c')), t('b')]);
  assert.deepEqual(back(t('a'), em(t('see https://a.b/c')), t('b')), [t('a'), em(t('see '), url('https://a.b/c')), t('b')]);
  // Nested: the address goes on through both closers to the b.
  assert.deepEqual(back(em({ type: 'underline', children: [t('https://a.b/c')] }), t('b')), [em({ type: 'underline', children: [url('https://a.b/c')] }), t('b')]);
});

test('an address held in [[ ]] keeps its trailing punctuation out and a [ before it as words', () => {
  // Import leaves a bare address's trailing . , : ; ! ? out of it, so [[ ]] does too: the same href either way.
  assert.equal(write(t('see https://a.b/c.'), t('x', 'em')), 'see [[https://a.b/c]].//x//\n');
  assert.deepEqual(back(t('see https://a.b/c.'), t('x', 'em')), [t('see '), url('https://a.b/c'), t('.'), em(t('x'))]);
  assert.deepEqual(back(t('https://a.b/c?!'), t('y')), [url('https://a.b/c'), t('?!y')]);
  assert.deepEqual(back(t('a'), t('https://a.b/c,', 'em'), t('b')), [t('a'), em(url('https://a.b/c'), t(',')), t('b')]);
  // A [ right before [[ would read as [[[, a page link to [https…: it is wrapped, words.
  assert.equal(write(t('[https://a.b/c'), t('x', 'em')), '%%[%%[[https://a.b/c]]//x//\n');
  assert.deepEqual(back(t('[https://a.b/c'), t('x', 'em')), [t('['), url('https://a.b/c'), em(t('x'))]);
  assert.deepEqual(back(t('see [https://a.b/c.'), t('x')), [t('see ['), url('https://a.b/c'), t('.x')]);
  // Punctuation only past the scheme is words to import, bare: it is wrapped whole, so it stays words and the
  // // of its scheme opens no italic, however short it is.
  assert.equal(write(t('https://.'), t('x', 'em')), '%%https://.%%//x//\n');
  assert.deepEqual(back(t('https://.'), t('x', 'em')), [t('https://.'), em(t('x'))]);
  assert.deepEqual(back(t('https://.', 'em'), t('b')), [em(t('https://.')), t('b')]);
  assert.deepEqual(back(t('see https://,'), t('y', 'underline')), [t('see https://,'), { type: 'underline', children: [t('y')] }]);
  assert.deepEqual(back(t('https://...'), t('x', 'em')), [t('https://...'), em(t('x'))]);
  assert.deepEqual(back(t('see https://...')), [t('see https://...')]);
});

test('an address with nothing an address holds after it is written as before, bare', () => {
  assert.equal(write(t('see https://a.b/c'), t(' x', 'em')), 'see https://a.b/c //x//\n');
  assert.equal(write(t('see https://a.b/c', 'em'), t(' next')), '//see https://a.b/c// next\n');
  assert.equal(write(t('see https://a.b/c', 'em')), '//see https://a.b/c//\n');
  assert.equal(write(t('https://a.b/c', 'strong'), t('x')), '**https://a.b/c**x\n');
  assert.equal(write(t('https://a.b/c'), t('x', 'strong')), 'https://a.b/c**x**\n');
  assert.equal(write(t('https://a.b/c', 's'), t('x')), '<del>https://a.b/c</del>x\n');
  assert.equal(write(t('at https://a.b/c.')), 'at https://a.b/c.\n');
  assert.deepEqual(back(t('https://a.b/c', 'em'), t(' x')), [em(url('https://a.b/c')), t(' x')]);
});

test('many addresses each before an italic are written in linear time and all read back', () => {
  const content = [];
  for (let i = 0; i < 20_000; i++) content.push(t(`https://a.b/${i}`), t('x', 'em'));
  const out = underBudget(1500, () => write(...content));
  assert.equal(out, `${Array.from({ length: 20_000 }, (_, i) => `[[https://a.b/${i}]]//x//`).join('')}\n`);
  const read = fromDokuWiki(out).doc.blocks[0].content;
  assert.equal(read.length, 40_000);
  assert.deepEqual(read.slice(-2), [url('https://a.b/19999'), em(t('x'))]);
});
