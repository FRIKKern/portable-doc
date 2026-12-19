// toTei: TEI reads a <ref target> as a list of addresses split at white space, and fromTei keeps no
// address holding { } < or >. A link's address with a space, a no-break space, a tab, a line end or one
// of those signs is written with each of them encoded, so the link reads back to the whole address, not its
// first piece. safeUrl still judges the address as given, so java<tab>script: is never a link.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTei } from './tei-import.js';
import { toTei } from './writers/tei.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const link = (href) => ({ type: 'link', href });
const p = (...content) => ({ type: 'paragraph', content });
const body = (out) => out.slice(out.indexOf('<body>'), out.indexOf('</body>'));
const first = (out) => fromTei(out).doc.blocks[0].content;

test('a link to an address with a space is written %20 and reads back as one link to the whole address', () => {
  const out = toTei({ blocks: [p(t('w', [link('https://e.x/a b')]))] });
  assert.match(body(out), /<ref target="https:\/\/e\.x\/a%20b">w<\/ref>/);
  assert.deepEqual(first(out), [{ type: 'link', href: 'https://e.x/a%20b', children: [{ type: 'text', value: 'w' }] }]);
});

test('a no-break space, an ideographic space, { } < and > in an address are each written encoded', () => {
  for (const [href, want] of [
    ['https://e.x/a b', 'https://e.x/a%C2%A0b'],
    ['https://e.x/a　b', 'https://e.x/a%E3%80%80b'],
    ['https://e.x/{id}', 'https://e.x/%7Bid%7D'],
    ['https://e.x/a<b>', 'https://e.x/a%3Cb%3E'],
    ['https://e.x/😀 x', 'https://e.x/😀%20x'],
  ]) {
    const out = toTei({ blocks: [p(t('before '), t('w', ['strong', link(href)]), t(' after'))] });
    const back = first(out).find((n) => n.type === 'link');
    assert.equal(back?.href, want, href);
  }
});

test('a link with no words keeps the address as written for its words, and an address with none of these signs is unchanged', () => {
  const out = toTei({ blocks: [p(t(' ', [link('https://e.x/a b')]))] });
  assert.match(body(out), /<ref target="https:\/\/e\.x\/a%20b">https:\/\/e\.x\/a b<\/ref>/);
  assert.match(body(toTei({ blocks: [p(t('w', [link('https://e.x/a?q=1&r=%20')]))] })), /<ref target="https:\/\/e\.x\/a\?q=1&amp;r=%20">w<\/ref>/);
});

test('a link to a heading in the doc still points at the heading', () => {
  const out = toTei({ blocks: [{ type: 'heading', level: 2, content: [t('Intro')] }, p(t('see', [link('#intro')]))] });
  assert.match(body(out), /<ref target="#intro">see<\/ref>/);
});

test('a tab, a line feed and a carriage return in an address are written %09, %0A and %0D, not dropped', () => {
  for (const [href, want] of [
    ['https://e.x/a\tb', 'https://e.x/a%09b'],
    ['https://e.x/a\nb', 'https://e.x/a%0Ab'],
    ['https://e.x/a\rb', 'https://e.x/a%0Db'],
    ['https://e.x/a\r\n\tb', 'https://e.x/a%0D%0A%09b'],
  ]) {
    const out = toTei({ blocks: [p(t('w', [link(href)]))] });
    assert.ok(body(out).includes(`<ref target="${want}">w</ref>`), href);
    assert.equal(first(out)[0].href, want, href);
    // A link node, not a link mark, is written the same way.
    const node = toTei({ blocks: [p({ type: 'link', href, children: [t('w')] })] });
    assert.ok(body(node).includes(`<ref target="${want}">w</ref>`), href);
  }
});

test('an address safeUrl turns down stays words, a tab or a line end in its scheme included', () => {
  for (const href of ['java\tscript:alert(1)', 'java\nscript:alert(1)', ' \tjavascript:alert(1)', 'data:text/html,x']) {
    const out = toTei({ blocks: [p(t('w', [link(href)]))] });
    assert.ok(!body(out).includes('<ref'), href);
    assert.deepEqual(first(out), [{ type: 'text', value: 'w' }], href);
  }
});

test('a tab or line end in the scheme or the opening ./ is dropped, as safeUrl reads it, so the link still reads back', () => {
  for (const [href, want] of [
    ['ht\ttps://e.x/a', 'https://e.x/a'],
    ['https\t://e.x/a', 'https://e.x/a'],
    ['mail\tto:a@e.x', 'mailto:a@e.x'],
    ['.\t/a', './a'],
    ['ht\ttps://e.x/a b\tc', 'https://e.x/a%20bc'],
  ]) {
    const out = toTei({ blocks: [p(t('w', [link(href)]))] });
    assert.ok(body(out).includes(`<ref target="${want}">w</ref>`), href);
    assert.equal(first(out)[0].href, want, href);
  }
});

test('a #fragment with a tab in it still points at its heading', () => {
  const out = toTei({ blocks: [{ type: 'heading', level: 2, content: [t('Intro')] }, p(t('see', [link('#\tintro')]))] });
  assert.match(body(out), /<ref target="#intro">see<\/ref>/);
});

test('spaces, tabs and line ends at the two ends of an address are cut, as fromTei trims a target', () => {
  const out = toTei({ blocks: [p(t('w', [link(' \t\nhttps://e.x/a b \r\n')]))] });
  assert.ok(body(out).includes('<ref target="https://e.x/a%20b">w</ref>'));
  assert.equal(first(out)[0].href, 'https://e.x/a%20b');
});

test('a long address full of spaces, tabs and long runs of them is written in linear time', () => {
  const piece = 'a b{c}<d>\te ';
  const href = `https://e.x/${piece.repeat(30_000)}z${' '.repeat(100_000)}y`;
  const want = `https://e.x/${'a%20b%7Bc%7D%3Cd%3E%09e%20'.repeat(30_000)}z${'%20'.repeat(100_000)}y`;
  const out = underBudget(400, () => toTei({ blocks: [p(t('w', [link(href)]))] }));
  assert.ok(body(out).includes(`<ref target="${want}">w</ref>`));
  assert.equal(first(out)[0].href, want);
});
