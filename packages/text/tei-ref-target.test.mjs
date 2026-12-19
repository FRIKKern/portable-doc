// toTei: TEI reads a <ref target> as a list of addresses split at white space, and fromTei keeps no
// address holding { } < or >. A link's address with a space, a no-break space, a tab or one of those
// signs is written with each of them encoded, so the link reads back to the whole address, not its first piece.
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

test('a long address full of spaces is written in linear time', () => {
  const href = `https://e.x/${'a b{c}<d> '.repeat(40_000)}`;
  const out = underBudget(400, () => toTei({ blocks: [p(t('w', [link(href)]))] }));
  assert.ok(!/target="[^"]*[\s{}<>]/.test(out));
});
