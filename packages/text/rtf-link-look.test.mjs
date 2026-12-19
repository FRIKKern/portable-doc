// fromRtf: the underline and colour toRtf writes for a link's look ({\fldrslt {\ul\cf1 words}}, as Word writes
// its Hyperlink style) are the link's look, not an underline mark on its words. An \ul on its own in a link's
// words, or an \ul and a \cf in different groups, is still the words' underline, and outside a link \ul\cf1
// is an underline as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromRtf, toRtf } from './index.js';

const t = (value) => ({ type: 'text', value });
const link = (href, ...children) => ({ type: 'link', href, children });
const under = (...children) => ({ type: 'underline', children });
const strong = (...children) => ({ type: 'strong', children });
const para = (...content) => ({ type: 'paragraph', content });
/** The blocks fromRtf reads from RTF body text, with no notices. */
function read(body) {
  const { doc, notices } = fromRtf(`{\\rtf1\\ansi ${body}\\par}`);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  return doc.blocks;
}
const field = (url, result) => `{\\field{\\*\\fldinst HYPERLINK "${url}"}{\\fldrslt ${result}}}`;

test('a link toRtf writes reads back as the link alone, with no underline round its words', () => {
  const blocks = [para(t('See '), link('https://example.com/a', t('the site')), t(' now.'))];
  const rtf = toRtf({ blocks });
  assert.ok(rtf.includes('{\\fldrslt {\\ul\\cf1 the site}}'));
  assert.deepEqual(fromRtf(rtf), { doc: { blocks }, notices: [] });
  // The same link as a marked text leaf.
  const marked = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'the site', marks: [{ type: 'link', attrs: { href: 'https://example.com/a' } }] }] }] };
  assert.deepEqual(fromRtf(toRtf(marked)).doc.blocks, [para(link('https://example.com/a', t('the site')))]);
});

test('an underlined, a bold and a plain link side by side toRtf writes read back each as written', () => {
  const blocks = [
    para(
      link('https://example.com/u', under(t('under'))),
      t(' and '),
      link('https://example.com/b', strong(t('bold'))),
      t(' and '),
      link('https://example.com/p', t('plain')),
    ),
  ];
  assert.deepEqual(fromRtf(toRtf({ blocks })), { doc: { blocks }, notices: [] });
  // A link with only some words underlined keeps those words' underline.
  const part = [para(link('https://example.com/x', t('a '), under(t('b')), t(' c')))];
  assert.deepEqual(fromRtf(toRtf({ blocks: part })), { doc: { blocks: part }, notices: [] });
});

test('a link as Word writes it, its Hyperlink style an \\ul and a \\cfN in either order, reads as the link alone', () => {
  for (const look of ['\\cs15\\ul\\cf2', '\\cf2\\ul', '\\ul\\cf1', '\\ul1\\cf3']) {
    assert.deepEqual(read(`See ${field('https://example.com/w', `{${look} the site}`)} now.`), [para(t('See '), link('https://example.com/w', t('the site')), t(' now.'))], look);
  }
});

test('an \\ul in a link with no colour set in its own group, or with \\cf0, is still the words\' underline', () => {
  const underlined = [para(link('https://example.com/a', under(t('the site'))))];
  assert.deepEqual(read(field('https://example.com/a', '{\\ul the site}')), underlined);
  assert.deepEqual(read(field('https://example.com/a', '{\\ul\\cf0 the site}')), underlined);
  // The colour in an outer group and the underline in an inner one: the underline is the words'.
  assert.deepEqual(read(field('https://example.com/a', '{\\cf1 {\\ul the site}}')), underlined);
  // \ul0 with a colour turns nothing on.
  assert.deepEqual(read(field('https://example.com/a', '{\\ul0\\cf1 the site}')), [para(link('https://example.com/a', t('the site')))]);
});

test('\\ul\\cf1 outside a link, and after the link ends, is an underline as before', () => {
  assert.deepEqual(read('{\\ul\\cf1 red} words'), [para(under(t('red')), t(' words'))]);
  assert.deepEqual(read(`${field('https://example.com/a', '{\\ul\\cf1 site}')} {\\ul\\cf1 after}`), [para(link('https://example.com/a', t('site')), t(' '), under(t('after')))]);
});

test('20,000 links toRtf writes read back in linear time, none underlined', () => {
  const n = 20_000;
  const content = [];
  for (let i = 0; i < n; i++) content.push(link(`https://example.com/${i}`, t(`w${i}`)), t(' '));
  content.pop();
  const rtf = toRtf({ blocks: [para(...content)] });
  const { doc } = underBudget(400, () => fromRtf(rtf));
  const got = doc.blocks[0].content.filter((c) => c.type === 'link');
  assert.equal(got.length, n);
  assert.ok(got.every((l) => l.children.length === 1 && l.children[0].type === 'text'));
});
