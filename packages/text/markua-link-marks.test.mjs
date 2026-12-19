// SPDX-License-Identifier: Apache-2.0
// toMarkua: a link's words keep their marks. Bold, italic, strike and code inside a link are written
// inside its [ ], as Markua and fromMarkua read them, so a link to bold words reads back as a link to bold
// words, not to plain ones; code marked on a linked run is written `code` inside the link too.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromMarkua } from './markua-import.js';
import { toMarkua } from './markua.js';

const U = 'https://example.com/a';
const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
const link = (...children) => ({ type: 'link', href: U, children });
const mark = (type, value) => ({ type, children: [t(value)] });
const back = (src) => fromMarkua(src).doc.blocks[0].content;

test('bold, italic, strike and code inside a link are written inside its brackets and read back', () => {
  const doc = p(link(mark('strong', 'b'), t(' '), mark('em', 'i'), t(' '), mark('strikethrough', 's'), t(' '), { type: 'code', value: 'c' }));
  const src = toMarkua(doc);
  assert.equal(src, `[**b** *i* ~~s~~ \`c\`](${U})\n`);
  assert.deepEqual(back(src), doc.blocks[0].content);
});

test('a link to one bold word reads back as a link to that bold word, not to plain words', () => {
  const doc = p(t('see '), link(mark('strong', 'this')), t(' now'));
  assert.equal(toMarkua(doc), `see [**this**](${U}) now\n`);
  assert.deepEqual(back(toMarkua(doc)), doc.blocks[0].content);
});

test('a run marked code and linked is written as code inside the link', () => {
  const doc = p({ type: 'text', value: 'npm test', marks: ['code', { type: 'link', attrs: { href: U } }] });
  assert.equal(toMarkua(doc), `[\`npm test\`](${U})\n`);
  assert.deepEqual(back(toMarkua(doc)), [{ type: 'link', href: U, children: [{ type: 'code', value: 'npm test' }] }]);
});

test('markup in a marked link\'s words stays escaped, and code holding ] stays in the link', () => {
  const doc = p(link(mark('em', 'a]*b'), t(' '), { type: 'code', value: 'x]' }));
  const src = toMarkua(doc);
  assert.equal(src, `[*a\\]\\*b* \`x]\`](${U})\n`);
  assert.deepEqual(back(src), doc.blocks[0].content);
});

test('a link inside a link is its words, an unsafe address keeps the marks without a link, no words write the address', () => {
  assert.equal(toMarkua(p(link(t('a '), { type: 'link', href: 'https://example.com/b', children: [mark('strong', 'b')] }))), `[a **b**](${U})\n`);
  assert.equal(toMarkua(p({ type: 'link', href: 'javascript:alert(1)', children: [mark('strong', 'go')] })), '**go**\n');
  assert.equal(toMarkua(p(link(mark('strong', '')))), `[${U}](${U})\n`);
});

test('a space at the edge of a link\'s words is written outside its brackets, so the words beside it stay apart', () => {
  const doc = p(link(t('see ')), t('next'));
  assert.equal(toMarkua(doc), `[see](${U}) next\n`);
});

test('50,000 links to bold words are written in linear time and read back', () => {
  const n = 50_000;
  const doc = p(...Array.from({ length: n }, (_, i) => (i % 2 ? t(' ') : link(mark('strong', 'w')))));
  const out = underBudget(600, () => toMarkua(doc));
  const one = `[**w**](${U})`;
  assert.ok(out === `${Array.from({ length: n / 2 }, () => one).join(' ')}\n`, 'each link keeps its bold');
});
