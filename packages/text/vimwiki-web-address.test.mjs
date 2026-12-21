// SPDX-License-Identifier: Apache-2.0
// toVimwiki: a bare web address in doc words is written as it stands where the VimWiki import reads it
// whole, so an _ in it (Hello_World) no longer becomes `_` code that cuts the address the link goes to.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromVimwiki } from './vimwiki-import.js';
import { toVimwiki } from './writers/vimwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const WIKI = 'https://en.wikipedia.org/wiki/Hello_World';
const DOCS = 'https://example.com/docs/snake_case_page?q=a_b*c';
const linkTo = (href) => ({ type: 'link', href, children: [t(href)] });
const back = (blocks) => fromVimwiki(toVimwiki({ blocks })).doc.blocks;
/** Every link's address in an import's blocks, in order. */
const hrefs = (x) => (Array.isArray(x) ? x.flatMap(hrefs) : x && typeof x === 'object' ? [...(x.type === 'link' ? [x.href] : []), ...Object.values(x).flatMap(hrefs)] : []);
/** The words of inline nodes, code and links as their words. */
const words = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : words(n.children ?? []))).join('');

test('a bare address holding _ or * in a paragraph is written as it stands and reads back as a link to that whole address', () => {
  assert.equal(toVimwiki([p(t(`Read ${WIKI} today.`))]), `Read ${WIKI} today.\n`);
  assert.deepEqual(back([p(t(`Read ${WIKI} today.`))]), [p(t('Read '), linkTo(WIKI), t(' today.'))]);
  assert.deepEqual(back([p(t(WIKI))]), [p(linkTo(WIKI))]);
  assert.deepEqual(back([p(t(`See ${DOCS}, or (${WIKI}).`))]), [p(t('See '), linkTo(DOCS), t(', or ('), linkTo(WIKI), t(').'))]);
  assert.deepEqual(back([p(t(`${WIKI} ${DOCS}`))]), [p(linkTo(WIKI), t(' '), linkTo(DOCS))]);
});

test('an address in bold or italic, after a marked run, in a bold run of words, a heading, an item, a cell or a quote reads back as that whole address', () => {
  assert.equal(toVimwiki([p(t(WIKI, ['strong']))]), `*${WIKI}*\n`);
  assert.deepEqual(back([p(t(WIKI, ['strong']))]), [p({ type: 'strong', children: [linkTo(WIKI)] })]);
  assert.deepEqual(back([p(t(WIKI, ['em']))]), [p({ type: 'em', children: [linkTo(WIKI)] })]);
  assert.deepEqual(back([p(t('see '), t(DOCS, ['strong']), t(' ok'))]), [p(t('see '), { type: 'strong', children: [linkTo(DOCS)] }, t(' ok'))]);
  assert.deepEqual(back([p({ type: 'strong', children: [t('a '), t(WIKI)] })]), [p({ type: 'strong', children: [t('a '), linkTo(WIKI)] })]);
  assert.deepEqual(hrefs(back([p(t('x', ['em']), t(WIKI))])), [WIKI]);
  const blocks = [
    { type: 'heading', level: 2, content: [t(`About ${WIKI}`)] },
    { type: 'list', items: [[t(DOCS)]] },
    { type: 'table', head: [[t('Page')]], rows: [[[t(WIKI)]]] },
    { type: 'blockquote', content: [t(`Read ${DOCS}`)] },
  ];
  assert.deepEqual(hrefs(back(blocks)), [WIKI, DOCS, WIKI, DOCS]);
});

test('where the import reads no address, or a mark round it could close inside it, the address is escaped as before and its words stay words', () => {
  // Right after a word, in the same run or the run before, the import reads no link: each _ stays in `code`.
  assert.equal(toVimwiki([p(t(`x${WIKI}`))]), 'xhttps://en.wikipedia.org/wiki/Hello`_`World\n');
  assert.equal(toVimwiki([p(t('x'), t(WIKI))]), 'xhttps://en.wikipedia.org/wiki/Hello`_`World\n');
  assert.deepEqual(back([p(t('x'), t(WIKI))]), [p(t('xhttps://en.wikipedia.org/wiki/Hello'), { type: 'code', value: '_' }, t('World'))]);
  // An _ before a non-word, ~~, ^ or ,, could close a mark written round the address: escaped, as before.
  for (const url of ['https://x.com/a_/b', 'https://x.com/a_', 'https://x.com/a~~b', 'https://x.com/a^b', 'https://x.com/a,,b', 'https://x.com/a*.b']) {
    const out = toVimwiki([p(t(url, ['strong']))]);
    assert.match(out, /`/, url);
    const [para] = back([p(t(url, ['strong']))]);
    assert.equal(para.content.length, 1, url);
    assert.equal(para.content[0].type, 'strong', url);
    assert.equal(words(para.content), url, url);
  }
  // A : after the address is no tag's opener; one after a space still is.
  assert.equal(toVimwiki([p(t(`${WIKI}: :tag`))]), `${WIKI}: \`:\`tag\n`);
  // No address after the scheme: text, escaped as before.
  assert.equal(toVimwiki([p(t('http:// and https://_'))]), 'http:// and https://`_`\n');
});

test('a mark round an address ending in its closer\'s character, or a marked run right after an address, keeps the mark and the address whole', () => {
  const mark = (value, m) => t(value, [m]);
  // A closer right after the address joins its last character: ~~ after a ~ ends the strike inside it.
  for (const [value, m, type] of [
    ['https://x/a_b~', 'strike', 'strikethrough'],
    ['https://x/a_b~ ', 'strike', 'strikethrough'],
    ['https://x/a_b,', 'sub', null],
    ['https://x/a_b^', 'sup', null],
    ['https://x/a_b*', 'strong', 'strong'],
    ['https://x/a_b_', 'em', 'em'],
  ]) {
    const [para] = back([p(mark(value, m))]);
    assert.equal(para.content.length, 1, value);
    if (type) assert.equal(para.content[0].type, type, value);
    else assert.deepEqual(para.content[0].marks, [m], value);
    assert.equal(words(para.content), value.trimEnd(), value);
  }
  // A marked run written right after an address: the address read whole would take the run's mark in.
  // (A * or _ right after a word opens no mark in the import, address or not: not checked here.)
  for (const [m, type] of [['sup', null], ['sub', null], ['strike', 'strikethrough']]) {
    const [para] = back([p(t('https://x/a_b'), mark('2', m))]);
    const last = para.content.at(-1);
    if (type) assert.deepEqual(last, { type, children: [t('2')] }, m);
    else assert.deepEqual(last, { type: 'text', value: '2', marks: [m] }, m);
    assert.equal(words(para.content), 'https://x/a_b2', m);
  }
  // A bare address that is a marked run's words, or ends one, stays whole before the mark's closer.
  assert.equal(toVimwiki([p(t('https://x/a_b', ['strike']))]), '~~https://x/a_b~~\n');
  assert.deepEqual(back([p(t('see '), t('https://x/a_b.', ['sub']), t(' ok'))]), [p(t('see '), { type: 'text', value: 'https://x/a_b.', marks: ['sub'] }, t(' ok'))]);
  // Sub words ending in , (address or not): the last , no longer joins the ,, closer.
  assert.equal(toVimwiki([p(t('a,', ['sub']))]), ',,a`,`,,\n');
  assert.deepEqual(back([p(t('a,', ['sub']), t(' b'))]), [p(t('a,', ['sub']), t(' b'))]);
  // A ` after an address is written as its look-alike, which an address holds: escaped, as before.
  assert.equal(toVimwiki([p(t('https://x/a_b`c'))]), 'https://x/a`_`b\uff40c\n');
  // An address that ends its run, with only spaces or the end after the paragraph, a cell or an item, stays whole.
  assert.deepEqual(hrefs(back([p(t(`see ${WIKI}  `)), { type: 'table', head: [[t(`${WIKI} `)]], rows: [] }, { type: 'list', items: [[t('a '), t(WIKI)]] }])), [WIKI, WIKI, WIKI]);
});

test('long runs of addresses, refused addresses and http after a word are written in linear time', () => {
  // Refused addresses (an _ before /) back to back: each is skipped whole, never searched again from inside.
  const refused = 'https://a_/'.repeat(20_000);
  const out = underBudget(250, () => toVimwiki([p(t(refused))]));
  assert.equal(out, `${'https://a`_`/'.repeat(20_000)}\n`);
  // http after a word, 40,000 times: no address is searched for.
  const glued = 'xhttp'.repeat(40_000);
  assert.equal(underBudget(250, () => toVimwiki([p(t(glued))])), `${glued}\n`);
  // 20,000 addresses written as they stand.
  const kept = `${WIKI} `.repeat(20_000).trimEnd();
  assert.equal(underBudget(250, () => toVimwiki([p(t(kept))])), `${kept}\n`);
});
