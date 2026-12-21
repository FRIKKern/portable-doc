// SPDX-License-Identifier: Apache-2.0
// toCreole: inline code holding }}}, which would end a {{{ }}} early, is written as ##mono## with its
// markup escaped, so it reads back as code, not as plain words. A # at either end of the code, or of the
// words beside it, gets its ~ so no # run joins the ## marks; a line opening with ## is that code, not a
// list. Its spaces and tabs are as written, its end spaces beside it. Written in linear time. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromCreole } from './creole-import.js';
import { toCreole } from './creole.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
const back = (doc) => fromCreole(toCreole(doc)).doc.blocks;
const para = (...content) => [{ type: 'paragraph', content }];

test('code holding }}} is written as ##mono## and reads back as that code', () => {
  assert.equal(toCreole(p(t('a}}}b', ['code']))), '##a~}~}~}b##\n');
  assert.deepEqual(back(p(t('a}}}b', ['code']))), para({ type: 'code', value: 'a}}}b' }));
  assert.deepEqual(back(p(t('x '), t('}}}}', ['code']), t(' y'))), para(t('x '), { type: 'code', value: '}}}}' }, t(' y')));
  assert.deepEqual(back(p(t('x'), t('a}}}b', ['code']), t('y'))), para(t('x'), { type: 'code', value: 'a}}}b' }, t('y')));
});

test('a # at either end of the code or of the words beside it stays a #, and no # run joins the marks', () => {
  assert.deepEqual(back(p(t('#a}}}#', ['code']))), para({ type: 'code', value: '#a}}}#' }));
  assert.deepEqual(back(p(t('a#'), t('}}}', ['code']), t('#b'))), para(t('a#'), { type: 'code', value: '}}}' }, t('#b')));
  assert.deepEqual(back(p(t('a##b}}}', ['code']))), para({ type: 'code', value: 'a##b}}}' }));
  // The doc's own # and ## opening a line still get their ~: only this writer's ## mark opens one bare.
  assert.deepEqual(back(p(t('##'))), para(t('##')));
  assert.deepEqual(back(p(t('# a'))), para(t('# a')));
});

test('the code keeps its markup, addresses, emoji and the marks round it', () => {
  for (const value of ['a**b//c__d}}}~|\\', '[[x]] {{y}} }}}', 'https://e.x/a##b}}}', '😀}}}😀']) {
    assert.deepEqual(back(p(t(value, ['code']))), para({ type: 'code', value }), value);
  }
  assert.deepEqual(back(p(t('a}}}b', ['code', 'bold']))), para({ type: 'strong', children: [{ type: 'code', value: 'a}}}b' }] }));
  const link = [{ type: 'link', attrs: { href: 'https://e.x/a' } }];
  assert.deepEqual(back(p(t('a}}}b', ['code', ...link]))), para({ type: 'link', href: 'https://e.x/a', children: [{ type: 'code', value: 'a}}}b' }] }));
  // Code with no }}} is {{{ }}} as before.
  assert.equal(toCreole(p(t('code', ['code']))), '{{{code}}}\n');
});

test('code holding }}} in a heading, a list item, a table cell and after a line break reads back as code', () => {
  const c = (v) => t(v, ['code']);
  const doc = {
    blocks: [
      { type: 'heading', level: 2, content: [c('h}}}')] },
      { type: 'list', ordered: false, items: [{ content: [{ type: 'paragraph', content: [c('#i}}}')] }] }] },
      { type: 'table', rows: [{ cells: [{ content: [{ type: 'paragraph', content: [c('a|}}}')] }] }] }] },
      { type: 'paragraph', content: [t('a'), { type: 'break' }, c('}}}')] },
    ],
  };
  const blocks = fromCreole(toCreole(doc)).doc.blocks;
  assert.deepEqual(blocks[0].content, [{ type: 'code', value: 'h}}}' }]);
  assert.deepEqual(blocks[1].items, [[{ type: 'code', value: '#i}}}' }]]);
  assert.deepEqual(blocks[2].rows, [[[{ type: 'code', value: 'a|}}}' }]]]);
  assert.deepEqual(blocks[3].content.at(-1), { type: 'code', value: '}}}' });
});

test('code holding }}} keeps its spaces and tabs as written, its end spaces beside it and a line break as a space', () => {
  const code = (value) => ({ type: 'code', value });
  assert.deepEqual(back(p(t('a}}}  b', ['code']))), para(code('a}}}  b')));
  assert.deepEqual(back(p(t('a}}}\tb', ['code']))), para(code('a}}}\tb')));
  assert.deepEqual(back(p(t('x'), t('a}}} \t b', ['code']), t('y'))), para(t('x'), code('a}}} \t b'), t('y')));
  // The import trims a mark's end spaces, so they are written beside the code, as words.
  assert.equal(toCreole(p(t('x'), t(' a}}}b ', ['code']), t('y'))), 'x ##a~}~}~}b## y\n');
  assert.deepEqual(back(p(t('x'), t(' a}}}b ', ['code']), t('y'))), para(t('x '), code('a}}}b'), t(' y')));
  // Creole's inline code is one line: each line break in it is a space, the spaces and tabs round it kept.
  assert.deepEqual(back(p(t('a}}}\nb', ['code']))), para(code('a}}} b')));
  assert.deepEqual(back(p(t('a}}}\n\tb', ['code']))), para(code('a}}} \tb')));
  assert.deepEqual(back(p(t('a}}}\r\n\nb', ['code']))), para(code('a}}}  b')));
});

test('a long run of code holding }}} and # is written in linear time', () => {
  const value = '#}}}'.repeat(50_000);
  const doc = p(t('#'), t(value, ['code']), t('#'));
  const out = underBudget(1000, () => toCreole(doc));
  assert.ok(out.startsWith('~###~#~}~}~}'));
  assert.deepEqual(fromCreole(out).doc.blocks, para(t('#'), { type: 'code', value }, t('#')));
});
