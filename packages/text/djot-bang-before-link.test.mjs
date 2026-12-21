// SPDX-License-Identifier: Apache-2.0
// toDjot: words that end in ! just before a link end in \!. Djot reads ![words](address) as an image, so
// "Wow!" then a link read back as "Wow" and an image, the ! and the link gone, and a paragraph of just !
// then a link read back as an image block. The Djot reader reads \! as a !.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDjot } from './djot-import.js';
import { toDjot } from './writers/djot.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const href = 'https://example.com/a';
const link = (...children) => ({ type: 'link', href, children });
const p = (...content) => ({ type: 'paragraph', content });
const back = (content) => fromDjot(toDjot([p(...content)])).doc.blocks;

test('words ending in ! before a link read back with their !, and the link as a link', () => {
  assert.equal(toDjot([p(t('Wow!'), link(t('go')))]), `Wow\\![go](${href})\n`);
  assert.deepEqual(back([t('Wow!'), link(t('go'))]), [p(t('Wow!'), link(t('go')))]);
  assert.deepEqual(back([t('Wow!'), t('go', { type: 'link', attrs: { href } }), t(' now')]), [p(t('Wow!'), link(t('go')), t(' now'))]);
});

test('a paragraph of just ! then a link reads back as that paragraph, not as an image', () => {
  assert.equal(toDjot([p(t('!'), link(t('go')))]), `\\![go](${href})\n`);
  assert.deepEqual(back([t('!'), link(t('go'))]), [p(t('!'), link(t('go')))]);
});

test("a backslash before the last ! stays a backslash, and a link's own brackets stay its words", () => {
  assert.equal(toDjot([p(t('a\\!'), link(t('go')))]), `a\\\\\\![go](${href})\n`);
  assert.deepEqual(back([t('a\\!'), link(t('go'))]), [p(t('a\\!'), link(t('go')))]);
  assert.deepEqual(back([t('see !'), link(t('[x]'))]), [p(t('see !'), link(t('[x]')))]);
});

test('a ! inside a link, inside a mark before one, or before anything else is written as it stands', () => {
  assert.equal(toDjot([p({ type: 'strong', children: [t('hey!')] }, link(t('go')))]), `*hey!*[go](${href})\n`);
  assert.equal(toDjot([p(t('a!'), { type: 'strong', children: [link(t('go'))] })]), `a!*[go](${href})*\n`);
  assert.equal(toDjot([p(t('a!'), { type: 'em', children: [t('b')] }, t(' c!'))]), 'a!_b_ c!\n');
  assert.equal(toDjot([p(link(t('go!')), link(t('on')))]), `[go!](${href})[on](${href})\n`);
  assert.deepEqual(back([link(t('go!')), link(t('on'))]), [p(link(t('go!')), link(t('on')))]);
});

test('many !-ending words beside links write and read back in linear time', () => {
  const N = 20000;
  const content = Array.from({ length: N }, (_, i) => [t(`w${i}!`), link(t('l'))]).flat();
  const out = underBudget(250, () => toDjot([p(...content)]));
  assert.equal(out.split('\\![l]').length - 1, N);
  const blocks = underBudget(500, () => fromDjot(out).doc.blocks);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].content.filter((n) => n.type === 'link').length, N);
  assert.equal(blocks[0].content.filter((n) => n.type === 'text' && n.value.endsWith('!')).length, N);
});
