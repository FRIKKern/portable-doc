// SPDX-License-Identifier: Apache-2.0
// Markdown import: a bare address ends before a run of ~ and * that closes it, as GFM ends one before
// trailing ~ and *, so ~~https://x/a~~, which toMarkdown writes for a struck address, reads back as
// the strike holding a link to https://x/a, not as ~~ and a link to https://x/a~~.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkdown, toMarkdown } from './index.js';
import { fromMarkua } from './markua-import.js';
import { toMarkua } from './markua.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const U = 'https://example.com/a';
const link = (href, children = [t(href)]) => ({ type: 'link', href, children });
const strike = (...children) => ({ type: 'strikethrough', children });
const read = (md) => fromMarkdown(md)[0].content;

test('a struck bare address toMarkdown writes reads back as the strike holding a link to that address', () => {
  const md = toMarkdown({ blocks: [p(t('Old: '), t(U, ['strike']), t(' now.'))] });
  assert.equal(md, `Old: ~~${U}~~ now.\n`);
  assert.deepEqual(read(md), [t('Old: '), strike(link(U)), t(' now.')]);
});

test('a struck address in bold or italic, or with an emoji in its path, reads back whole', () => {
  for (const [marks, outer] of [[['bold', 'strike'], 'strong'], [['italic', 'strike'], 'em']]) {
    const md = toMarkdown({ blocks: [p(t('x '), t(U, marks), t(' y'))] });
    assert.deepEqual(read(md), [t('x '), { type: outer, children: [strike(link(U))] }, t(' y')], md);
  }
  assert.deepEqual(read(`x ~~**${U}**~~ y`), [t('x '), strike({ type: 'strong', children: [link(U)] }), t(' y')]);
  const emoji = 'https://example.com/\u{1F600}';
  assert.deepEqual(read(`~~${emoji}~~`), [strike(link(emoji))]);
});

test('a ~ inside an address stays in it; only the ~ and * that end it are left out, as GFM leaves them out', () => {
  assert.deepEqual(read('see https://example.com/~user/ ok'), [t('see '), link('https://example.com/~user/'), t(' ok')]);
  assert.deepEqual(read('~~https://example.com/a~b~~'), [strike(link('https://example.com/a~b'))]);
  assert.deepEqual(read(`${U}~~ end`), [link(U), t('~~ end')]);
  assert.deepEqual(read('x ~~me@example.com~~ y'), [t('x '), strike(link('mailto:me@example.com', [t('me@example.com')])), t(' y')]);
});

test('Markua, read through the same Markdown reader, keeps a struck address toMarkua writes', () => {
  const back = fromMarkua(toMarkua({ blocks: [p(t('x '), t(U, ['strike']), t(' y'))] }));
  assert.deepEqual(back.doc.blocks[0].content, [t('x '), strike(link(U)), t(' y')]);
});

test('a long paragraph of struck addresses, and an address ending in a long run of ~ and *, read in linear time', () => {
  const many = Array.from({ length: 20000 }, (_, i) => `~~https://example.com/${i}~~`).join(' ');
  const content = underBudget(1500, () => read(many));
  assert.equal(content.filter((n) => n.type === 'strikethrough').length, 20000);
  assert.deepEqual(content[0], strike(link('https://example.com/0')));
  const run = '~*'.repeat(100000);
  const tail = underBudget(1000, () => read(`${U}${run}`));
  assert.deepEqual(tail[0], link(U));
});
