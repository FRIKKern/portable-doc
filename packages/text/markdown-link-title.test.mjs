// SPDX-License-Identifier: Apache-2.0
// A link's title in Markdown: [words](url "title") is written from the link mark's title and read
// back into it, in inline and reference-style links, a " or ) in it escaped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

const linked = (value, href, title) => ({ type: 'text', value, marks: [{ type: 'link', attrs: { href, ...(title === undefined ? {} : { title }) } }] });
const para = (...content) => ({ type: 'paragraph', content });
const t = (value) => ({ type: 'text', value });

/** Each link the read blocks hold, as { href, title }. */
function linksOf(v, out = []) {
  if (Array.isArray(v)) for (const x of v) linksOf(x, out);
  else if (v && typeof v === 'object') {
    if (v.type === 'link' && typeof v.href === 'string') out.push({ href: v.href, title: v.title });
    for (const x of Object.values(v)) linksOf(x, out);
  }
  return out;
}

test('a link with a title writes [w](url "t") and reads back with the same title', () => {
  const md = toMarkdown([para(t('See '), linked('the map', 'https://example.com/map', 'Opens the map'), t('.'))]);
  assert.equal(md, 'See [the map](https://example.com/map "Opens the map").\n');
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/map', title: 'Opens the map' }]);
});

test('a title holding " and ) is escaped and round-trips', () => {
  const title = 'Say "hi" (twice) & go\\';
  const md = toMarkdown([para(linked('words', 'https://example.com/q', title))]);
  assert.equal(md, '[words](https://example.com/q "Say \\"hi\\" \\(twice\\) \\& go\\\\")\n');
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/q', title }]);
});

test('a link without a title writes no quotes and reads back with none', () => {
  const md = toMarkdown([para(linked('plain', 'https://example.com/p'))]);
  assert.equal(md, '[plain](https://example.com/p)\n');
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/p', title: undefined }]);
  assert.equal(toMarkdown([para(linked('empty', 'https://example.com/p', ''))]), '[empty](https://example.com/p)\n');
});

test('a link node keeps its title too', () => {
  const md = toMarkdown([para({ type: 'link', href: 'https://example.com/n', title: 'Node title', children: [t('node')] })]);
  assert.equal(md, '[node](https://example.com/n "Node title")\n');
});

test('a reference-style link writes its title in the definition; one address with two titles takes two numbers', () => {
  const doc = [
    para(linked('the map', 'https://example.com/map', 'Opens "the" map'), t(' and '), linked('again', 'https://example.com/map', 'Opens "the" map')),
    para(linked('bare', 'https://example.com/map'), t(' and '), linked('other', 'https://example.com/map', 'Other')),
  ];
  const md = toMarkdown(doc, { links: 'reference' });
  assert.equal(
    md,
    '[the map][1] and [again][1]\n\n[bare][2] and [other][3]\n\n[1]: https://example.com/map "Opens \\"the\\" map"\n[2]: https://example.com/map\n[3]: https://example.com/map "Other"\n',
  );
  assert.deepEqual(linksOf(fromMarkdown(md)).map((l) => l.title), ['Opens "the" map', 'Opens "the" map', undefined, 'Other']);
});

test('round-trip Markdown writes a titled link as Markdown, not a JSON fence, and reads it back the same', () => {
  const blocks = [para(t('See '), { type: 'link', href: 'https://example.com/map', title: 'Opens "the" map', children: [t('the map')] })];
  const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.equal(markdown, 'See [the map](https://example.com/map "Opens \\"the\\" map")\n');
  assert.deepEqual(fromMarkdown(markdown), blocks);
});
