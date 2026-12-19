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

/** Every link's address in inline nodes, in order. */
const hrefs = (nodes) => nodes.flatMap((n) => [...(n.type === 'link' ? [n.href] : []), ...hrefs(n.children ?? [])]);

test('a ~~ run that would leave no host after :// is no address, so nothing links to https:// alone', () => {
  for (const md of ['https://~~', 'x ~~https://~~ y', '~~https://~~']) assert.ok(!hrefs(read(md)).includes('https://'), md);
  assert.deepEqual(read('x ~~https://~~ y'), [t('x '), strike(t('https://')), t(' y')]);
});

test('the . , : ; ! ? before the closing ~~ are left out of the address too, as GFM leaves them out', () => {
  assert.deepEqual(read('~~https://example.com/a.~~'), [strike(link(U), t('.'))]);
  assert.deepEqual(read('~~https://example.com/a?!~~'), [strike(link(U), t('?!'))]);
  assert.deepEqual(read('x ~~https://example.com/a,;:~~ y'), [t('x '), strike(link(U), t(',;:')), t(' y')]);
  assert.deepEqual(read('https://example.com/a.*'), [link(U), t('.*')]);
});

test('a ~ after an even run of backslashes is bare and closes the strike; after an odd run it is escaped and stays', () => {
  const even = 'https://example.com/a\\\\';
  assert.deepEqual(read(`~~${even}~~`), [strike(link(even))]);
  assert.deepEqual(read(`x ~~${even}~~ y`), [t('x '), strike(link(even)), t(' y')]);
  assert.deepEqual(read('https://example.com/a\\~'), [link('https://example.com/a\\~')]);
  assert.ok(!read('~~https://example.com/a\\~~').some((n) => n.type === 'strikethrough'));
});

test('a long paragraph of struck addresses, and an address ending in a long run of ~ and *, read in linear time', () => {
  const many = Array.from({ length: 20000 }, (_, i) => `~~https://example.com/${i}~~`).join(' ');
  const content = underBudget(1500, () => read(many));
  assert.equal(content.filter((n) => n.type === 'strikethrough').length, 20000);
  assert.deepEqual(content[0], strike(link('https://example.com/0')));
  // A run of one closer, or of ~ and punctuation; ~ and * taking turns is markdown-it's own delimiter cost.
  for (const run of ['~'.repeat(200000), '*'.repeat(200000), '.~,!'.repeat(50000)]) {
    assert.deepEqual(underBudget(1000, () => read(`${U}${run}`))[0], link(U));
  }
  const slashed = Array.from({ length: 100 }, () => `~~https://example.com/a${'\\'.repeat(2000)}~~`).join(' ');
  assert.equal(underBudget(1000, () => read(slashed)).filter((n) => n.type === 'strikethrough').length, 100);
});
