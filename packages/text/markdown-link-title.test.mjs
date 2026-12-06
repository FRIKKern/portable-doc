// A link's title in Markdown, both ways: toMarkdown writes [words](url "title") (or the title in a
// reference link's definition), and fromMarkdown reads it back into the link.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

const t = (value, marks = []) => ({ type: 'text', value, marks });
const titled = (words, href, title) => ({ type: 'paragraph', content: [t('See '), t(words, [{ type: 'link', href, ...(title === undefined ? {} : { title }) }]), t('.')] });

/** Each link fromMarkdown reads in `blocks`, as { href, title, words }. */
function linksOf(blocks) {
  const out = [];
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== 'object') return;
    if (x.type === 'link') out.push({ href: x.href, title: x.title, words: (x.children ?? []).map((c) => c.value ?? '').join('') });
    for (const m of Array.isArray(x.marks) ? x.marks : []) if (m?.type === 'link') out.push({ href: m.href, title: m.title, words: x.value });
    for (const k of ['content', 'children', 'items', 'blocks']) if (k in x) walk(x[k]);
  };
  walk(blocks);
  return out;
}

test('a link with a title writes [w](url "t") and reads back with the same title', () => {
  const md = toMarkdown([titled('the map', 'https://example.com/map', 'Opens the map')]);
  assert.equal(md, 'See [the map](https://example.com/map "Opens the map").\n');
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/map', title: 'Opens the map', words: 'the map' }]);
});

test('a title holding " and ) is escaped and round-trips', () => {
  const title = 'Say "hi" (or not) \\ & more';
  const md = toMarkdown([titled('the map', 'https://example.com/map', title)]);
  assert.equal(md, 'See [the map](https://example.com/map "Say \\"hi\\" \\(or not\\) \\\\ \\& more").\n');
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/map', title, words: 'the map' }]);
});

test('a link without a title writes no quotes, and reads back with none', () => {
  for (const title of [undefined, '']) {
    const md = toMarkdown([titled('the map', 'https://example.com/map', title)]);
    assert.equal(md, 'See [the map](https://example.com/map).\n');
    assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/map', title: undefined, words: 'the map' }]);
  }
});

test('a reference-style link keeps its title in the definition; one address with two titles is two references', () => {
  const blocks = [titled('the map', 'https://example.com/map', 'Opens "the" map'), titled('it', 'https://example.com/map', 'Opens "the" map'), titled('plain', 'https://example.com/map')];
  const md = toMarkdown(blocks, { links: 'reference' });
  assert.match(md, /^\[1\]: https:\/\/example\.com\/map "Opens \\"the\\" map"$/m);
  assert.match(md, /^\[2\]: https:\/\/example\.com\/map$/m);
  assert.deepEqual(linksOf(fromMarkdown(md)).map((l) => [l.words, l.title]), [['the map', 'Opens "the" map'], ['it', 'Opens "the" map'], ['plain', undefined]]);
});

test('two neighbouring words linked to one address with different titles stay two links', () => {
  const md = toMarkdown([{ type: 'paragraph', content: [t('a', [{ type: 'link', href: 'https://example.com/', title: 'One' }]), t('b', [{ type: 'link', href: 'https://example.com/', title: 'Two' }])] }]);
  assert.equal(md, '[a](https://example.com/ "One")[b](https://example.com/ "Two")\n');
});

test('round-trip Markdown writes a titled link node as Markdown, not JSON, and reads back the same blocks', () => {
  // The link in the shape fromMarkdown reads it: a link node with its words as children.
  const v = (value) => ({ type: 'text', value });
  const blocks = [{ type: 'paragraph', content: [v('See '), { type: 'link', href: 'https://example.com/map', title: 'Opens "the" map', children: [v('the map')] }, v('.')] }];
  const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.equal(markdown, 'See [the map](https://example.com/map "Opens \\"the\\" map").\n');
  assert.deepEqual(fromMarkdown(markdown), blocks);
});
