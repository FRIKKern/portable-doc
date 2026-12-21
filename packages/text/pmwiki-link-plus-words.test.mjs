// toPmWiki: a link whose words are a lone + writes the + in [= =], since PmWiki reads [[target | +]]
// as the target's title. So a link to https://example.com/a with the words + reads back as a link
// with the words +, not the address.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromPmWiki } from './pmwiki-import.js';
import { toPmWiki } from './writers/pmwiki.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const link = (href) => ({ type: 'link', attrs: { href } });
const p = (...content) => ({ type: 'paragraph', content });
const back = (doc) => fromPmWiki(toPmWiki(doc)).doc.blocks[0].content;

test('a link to an address with the words + reads back as that link with the words +', () => {
  const doc = [p(t('see '), t('+', [link('https://example.com/a')]), t(' now'))];
  assert.equal(toPmWiki(doc), 'see [[https://example.com/a | [=+=]]] now\n');
  assert.deepEqual(back(doc), [
    { type: 'text', value: 'see ' },
    { type: 'link', href: 'https://example.com/a', children: [{ type: 'text', value: '+' }] },
    { type: 'text', value: ' now' },
  ]);
});

test('a link to another doc with the words + reads back as that link with the words +', () => {
  const doc = [p(t('+', [link('./other.json')]))];
  assert.equal(toPmWiki(doc), '[[other | [=+=]]]\n');
  assert.deepEqual(back(doc), [{ type: 'link', href: './other.json', children: [{ type: 'text', value: '+' }] }]);
});

test('words that only hold a + among others, and a bold +, are written as before', () => {
  assert.equal(toPmWiki([p(t('+x', [link('https://example.com/a')]))]), '[[https://example.com/a | +x]]\n');
  assert.equal(toPmWiki([p(t('a + b', [link('https://example.com/a')]))]), '[[https://example.com/a | a + b]]\n');
  const bold = [p(t('+', [link('https://example.com/a'), 'bold']))];
  assert.deepEqual(back(bold), [{ type: 'link', href: 'https://example.com/a', children: [{ type: 'strong', children: [{ type: 'text', value: '+' }] }] }]);
});

test('20 000 links with the words + write in linear time and each reads back as +', () => {
  const n = 20000;
  const doc = [p(...Array.from({ length: n }, (_, i) => [t('+', [link(`https://example.com/${i}`)]), t(' ')]).flat().slice(0, -1))];
  const out = underBudget(500, () => toPmWiki(doc));
  assert.equal(out.split('[=+=]').length - 1, n);
  const kids = fromPmWiki(out).doc.blocks[0].content.filter((k) => k.type === 'link');
  assert.equal(kids.length, n);
  assert.ok(kids.every((k) => k.children.length === 1 && k.children[0].value === '+'));
});
