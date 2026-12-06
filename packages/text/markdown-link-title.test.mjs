// Markdown keeps a link's title both ways: toMarkdown writes a link mark's (or link node's) title as
// [words](url "title"), escaped, and in a reference link's definition; fromMarkdown reads a written
// title onto the link it makes. A link with no title is written with no quotes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const linked = (words, href, title) => t(words, [{ type: 'link', href, ...(title === undefined ? {} : { title }) }]);
const MAP = 'https://example.com/map';

/** Every link node fromMarkdown read, as { href, title, words }. */
function linksOf(value, out = []) {
  if (Array.isArray(value)) for (const v of value) linksOf(v, out);
  else if (value && typeof value === 'object') {
    if (value.type === 'link') out.push({ href: value.href, title: value.title, words: (value.children ?? []).map((c) => c.value ?? '').join('') });
    for (const v of Object.values(value)) if (v && typeof v === 'object') linksOf(v, out);
  }
  return out;
}

test('a link mark with a title is written [words](url "title") and reads back with that title', () => {
  const md = toMarkdown([p(t('See '), linked('the map', MAP, 'Opens the map'), t('.'))]);
  assert.equal(md, `See [the map](${MAP} "Opens the map").\n`);
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: MAP, title: 'Opens the map', words: 'the map' }]);
});

test('a title holding " ) ( \\ and & is escaped inside its quotes and reads back whole', () => {
  const title = 'Say "hi" (now) \\ & &amp; then)';
  const md = toMarkdown([p(linked('the map', MAP, title))]);
  assert.equal(md, `[the map](${MAP} "Say \\"hi\\" \\(now\\) \\\\ \\& \\&amp; then\\)")\n`);
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: MAP, title, words: 'the map' }]);
});

test('a link with no title, or an empty one, is written with no quotes and reads back with none', () => {
  for (const title of [undefined, '']) {
    const md = toMarkdown([p(linked('the map', MAP, title))]);
    assert.equal(md, `[the map](${MAP})\n`);
    assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: MAP, title: undefined, words: 'the map' }]);
  }
});

test('a link node keeps its title too', () => {
  const md = toMarkdown([p({ type: 'link', href: MAP, title: 'Opens the map', children: [t('the map')] })]);
  assert.equal(md, `[the map](${MAP} "Opens the map")\n`);
});

test('a reference-style link writes its title in its definition, and reads back with it', () => {
  const md = toMarkdown([p(linked('the map', MAP, 'Opens the map'), t(', '), linked('again', MAP, 'Opens the map'), t(', '), linked('bare', MAP))], { links: 'reference' });
  // One address under one title is one number; the same address with no title is another.
  assert.equal(md, `[the map][1], [again][1], [bare][2]\n\n[1]: ${MAP} "Opens the map"\n[2]: ${MAP}\n`);
  assert.deepEqual(linksOf(fromMarkdown(md)), [
    { href: MAP, title: 'Opens the map', words: 'the map' },
    { href: MAP, title: 'Opens the map', words: 'again' },
    { href: MAP, title: undefined, words: 'bare' },
  ]);
});
