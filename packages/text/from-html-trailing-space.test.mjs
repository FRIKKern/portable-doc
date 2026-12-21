// SPDX-License-Identifier: Apache-2.0
// fromHtml cuts the HTML white space (space, tab, line feed, carriage return, form feed) that ends a
// run of inline content, and only that: a vertical tab, a no-break space and the wide Unicode spaces
// are words. The cut walks back from the end, so a long run of <br>s before a word stays linear.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });

test('trailing space, tab, line feed, carriage return and form feed are cut; nothing else is', () => {
  assert.deepEqual(fromHtml(''), []);
  assert.deepEqual(fromHtml('<p> \t\n\r\f</p>'), []);
  assert.deepEqual(fromHtml('<p><br><br></p>'), []);
  assert.deepEqual(fromHtml('<p>a <br> b <br>\f</p>'), [para(t('a\nb'))]);
  assert.deepEqual(fromHtml('<p>a<br><br>\n</p>'), [para(t('a'))]);
  assert.deepEqual(fromHtml('<p>a\u000b<br> </p>'), [para(t('a\u000b'))]);
  assert.deepEqual(fromHtml('<p>a&nbsp;</p>'), [para(t('a '))]);
  assert.deepEqual(fromHtml('<p>a <br></p>'), [para(t('a '))]);
  assert.deepEqual(fromHtml('<p>a 　 <br></p>'), [para(t('a 　 '))]);
  assert.deepEqual(fromHtml('<p>a<b>b<br> </b><br>\n</p>'), [para(t('a'), { type: 'strong', children: [t('b\n')] })]);
  assert.deepEqual(fromHtml('<p><br><br>x</p>'), [para(t('\n\nx'))]);
});

test('headings, table cells, list items and quotes cut the same trailing space', () => {
  assert.deepEqual(fromHtml('<h2>T<br>\t</h2>'), [{ type: 'heading', level: 2, content: [t('T')] }]);
  assert.deepEqual(fromHtml('<table><tr><th>h<br></th></tr><tr><td>c<br>\n</td></tr></table>'), [
    { type: 'table', head: [[t('h')]], rows: [[[t('c')]]] },
  ]);
  assert.deepEqual(fromHtml('<ul><li>a<br> <ul><li>b<br></li></ul></li></ul>'), [
    {
      type: 'list',
      ordered: false,
      items: [{ content: [t('a')], children: [{ type: 'list', ordered: false, items: [[t('b')]] }] }],
    },
  ]);
  assert.deepEqual(fromHtml('<blockquote><p>q<br></p><footer>- Ann<br></footer></blockquote>'), [
    { type: 'blockquote', content: [t('q')], attribution: 'Ann' },
  ]);
});

test('a long run of <br>s or white space before the last word is read in linear time', () => {
  const N = 80_000;
  const rows = [
    ['<p>', '</p>', (c) => [para(c)]],
    ['<h2>', '</h2>', (c) => [{ type: 'heading', level: 2, content: [c] }]],
    ['<ul><li>', '</li></ul>', (c) => [{ type: 'list', ordered: false, items: [[c]] }]],
    ['<blockquote><p>', '</p></blockquote>', (c) => [{ type: 'blockquote', content: [c] }]],
  ];
  for (const [open, close, want] of rows) {
    const blocks = underBudget(1000, () => fromHtml(`${open}${'<br>'.repeat(N)}x${close}`));
    assert.deepEqual(blocks, want(t(`${'\n'.repeat(N)}x`)), open);
    assert.ok(validate({ blocks }).ok, open);
  }
  const spaced = underBudget(1000, () => fromHtml(`<p>a${'<br> \t'.repeat(N)}x</p>`));
  assert.deepEqual(spaced, [para(t(`a${'\n'.repeat(N)}x`))]);
});
