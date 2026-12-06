import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

// Markdown keeps a link's title both ways: a link mark's title is written [words](url "title"), or
// in its reference definition, and fromMarkdown reads a written title into the link.

const para = (...content) => [{ type: 'paragraph', content }];
const linked = (value, href, title) => ({ type: 'text', value, marks: [{ type: 'link', href, ...(title === undefined ? {} : { title }) }] });

/** Every link node fromMarkdown reads, as { href, title, words }. */
function linksOf(blocks) {
  const out = [];
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== 'object') return;
    if (x.type === 'link') out.push({ href: x.href, title: x.title, words: (x.children ?? []).map((c) => c.value ?? '').join('') });
    Object.values(x).forEach(walk);
  };
  walk(blocks);
  return out;
}

test('a link mark with a title writes [words](url "title") and reads back with that title', () => {
  const md = toMarkdown(para(linked('the map', 'https://example.com/map', 'Opens the map')));
  assert.equal(md.trim(), '[the map](https://example.com/map "Opens the map")');
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/map', title: 'Opens the map', words: 'the map' }]);
});

test('a title holding " and ) is escaped, and reads back as written', () => {
  const title = 'Say "hi" (twice) & go\\';
  const md = toMarkdown(para(linked('hello', 'https://example.com/hi', title)));
  assert.equal(md.trim(), '[hello](https://example.com/hi "Say \\"hi\\" \\(twice\\) \\& go\\\\")');
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/hi', title, words: 'hello' }]);
});

test('a link without a title, or with an empty one, writes no quotes and reads back with none', () => {
  for (const title of [undefined, '']) {
    const md = toMarkdown(para(linked('the guide', 'https://example.com/guide', title)));
    assert.equal(md.trim(), '[the guide](https://example.com/guide)');
    const [l] = linksOf(fromMarkdown(md));
    assert.equal(l.title, undefined);
  }
});

test('a link node keeps its title too', () => {
  const node = { type: 'link', href: 'https://example.com/node', title: 'The node', children: [{ type: 'text', value: 'node' }] };
  assert.equal(toMarkdown(para(node)).trim(), '[node](https://example.com/node "The node")');
});

test('a reference-style link writes its title in the definition, and reads back with it', () => {
  const doc = para(linked('the map', 'https://example.com/map', 'Opens the map'), { type: 'text', value: ' and ' }, linked('again', 'https://example.com/map'));
  const md = toMarkdown(doc, { links: 'reference' });
  assert.match(md, /^\[the map\]\[1\] and \[again\]\[1\]$/m);
  assert.match(md, /^\[1\]: https:\/\/example\.com\/map "Opens the map"$/m);
  assert.deepEqual(
    linksOf(fromMarkdown(md)).map((l) => l.title),
    ['Opens the map', 'Opens the map'],
  );
});

test('round-trip Markdown writes a titled link node as Markdown, not a fence, and reads it back the same', () => {
  const doc = para({ type: 'link', href: 'https://example.com/map', title: 'Opens the map', children: [{ type: 'text', value: 'the map' }] });
  const { markdown, lost } = toMarkdown(doc, { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.doesNotMatch(markdown, /portabledoc/);
  assert.match(markdown, /\[the map\]\(https:\/\/example\.com\/map "Opens the map"\)/);
  assert.deepEqual(fromMarkdown(markdown), doc);
});
