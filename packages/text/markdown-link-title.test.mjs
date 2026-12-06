// A link's title in Markdown, both ways: toMarkdown writes a link mark's title as [words](url "title")
// (in the definition for reference links), and fromMarkdown reads a written title into the link.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

const link = (value, href, title) => ({ type: 'text', value, marks: [{ type: 'link', href, ...(title === undefined ? {} : { title }) }] });
const para = (...content) => ({ type: 'paragraph', content });
const t = (value) => ({ type: 'text', value });

/** Each link node of read blocks, as { href, title, words }. */
function linksOf(value, out = []) {
  if (Array.isArray(value)) for (const v of value) linksOf(v, out);
  else if (value && typeof value === 'object') {
    if (value.type === 'link') out.push({ href: value.href, title: value.title, words: (value.children ?? []).map((c) => c.value ?? '').join('') });
    for (const v of Object.values(value)) linksOf(v, out);
  }
  return out;
}

test('a link with a title writes [words](url "title") and reads back with the same title', () => {
  const md = toMarkdown([para(t('See '), link('the map', 'https://example.com/map', 'Opens the map'), t('.'))]);
  assert.equal(md, 'See [the map](https://example.com/map "Opens the map").\n');
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/map', title: 'Opens the map', words: 'the map' }]);
});

test('a title holding " and ) is escaped and round-trips', () => {
  const title = 'The "full" guide (part 2) & more \\ end';
  const md = toMarkdown([para(link('the guide', 'https://example.com/guide', title))]);
  assert.equal(md, '[the guide](https://example.com/guide "The \\"full\\" guide \\(part 2\\) \\& more \\\\ end")\n');
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/guide', title, words: 'the guide' }]);
});

test('a link with no title, or an empty one, writes no quotes and reads back with none', () => {
  for (const title of [undefined, '']) {
    const md = toMarkdown([para(link('the map', 'https://example.com/map', title))]);
    assert.equal(md, '[the map](https://example.com/map)\n', String(title));
    assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/map', title: undefined, words: 'the map' }]);
  }
});

test('a reference link writes its title in the definition; one address with two titles takes two numbers', () => {
  const doc = [para(link('map', 'https://example.com/map', 'Opens the map'), t(', '), link('again', 'https://example.com/map', 'Opens the map'), t(' and '), link('plain', 'https://example.com/map'))];
  const md = toMarkdown(doc, { links: 'reference' });
  assert.equal(md, '[map][1], [again][1] and [plain][2]\n\n[1]: https://example.com/map "Opens the map"\n[2]: https://example.com/map\n');
  assert.deepEqual(linksOf(fromMarkdown(md)), [
    { href: 'https://example.com/map', title: 'Opens the map', words: 'map' },
    { href: 'https://example.com/map', title: 'Opens the map', words: 'again' },
    { href: 'https://example.com/map', title: undefined, words: 'plain' },
  ]);
});

test('a link node with a title writes it too, and round-trip Markdown keeps it without a fence', () => {
  const block = para(t('See '), { type: 'link', href: 'https://example.com/map', title: 'Opens the map', children: [t('the map')] }, t('.'));
  assert.equal(toMarkdown([block]), 'See [the map](https://example.com/map "Opens the map").\n');
  const { markdown, lost } = toMarkdown([block], { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.doesNotMatch(markdown, /portabledoc/);
  assert.deepEqual(linksOf(fromMarkdown(markdown)), [{ href: 'https://example.com/map', title: 'Opens the map', words: 'the map' }]);
});
