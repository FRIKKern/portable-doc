// Markdown keeps a link's title both ways: toMarkdown writes [words](url "title"), and in a
// reference definition [n]: url "title", with a " or ) in it escaped; fromMarkdown reads the
// title back onto the link.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown, toPlainText } from './index.js';

const linked = (value, href, title) => ({ type: 'text', value, marks: [{ type: 'link', href, ...(title === undefined ? {} : { title }) }] });
const para = (...content) => ({ type: 'paragraph', content });
const t = (value) => ({ type: 'text', value });

/** Each link node fromMarkdown read, as { href, title, words }. */
function linksOf(blocks) {
  const out = [];
  const words = (x) => (Array.isArray(x) ? x.map(words).join('') : x && typeof x === 'object' ? (x.type === 'text' ? String(x.value ?? '') : words(x.children ?? x.content)) : '');
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== 'object') return;
    if (x.type === 'link') return void out.push({ href: x.href, title: x.title, words: words(x.children) });
    Object.values(x).forEach(walk);
  };
  walk(blocks);
  return out;
}

test('a link with a title writes [words](url "title") and reads back with the same title', () => {
  const md = toMarkdown([para(t('See '), linked('the map', 'https://example.com/map', 'Opens the map'), t('.'))]);
  assert.equal(md, 'See [the map](https://example.com/map "Opens the map").\n');
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/map', title: 'Opens the map', words: 'the map' }]);
});

test('a title holding ", ( and ) is escaped and round-trips as written', () => {
  const title = 'Say "hi" (now) & \\ go';
  const md = toMarkdown([para(linked('the map', 'https://example.com/map', title))]);
  assert.equal(md, '[the map](https://example.com/map "Say \\"hi\\" \\(now\\) \\& \\\\ go")\n');
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/map', title, words: 'the map' }]);
});

test('a link without a title, or with an empty one, writes no quotes and reads back with no title', () => {
  for (const title of [undefined, '']) {
    const md = toMarkdown([para(linked('the map', 'https://example.com/map', title))]);
    assert.equal(md, '[the map](https://example.com/map)\n');
    assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: 'https://example.com/map', title: undefined, words: 'the map' }]);
  }
});

test('a link node and a mark under attrs keep their title too', () => {
  const node = { type: 'link', href: 'https://example.com/node', title: 'The node', children: [t('the node')] };
  const attrs = { type: 'text', value: 'the attrs', marks: [{ type: 'link', attrs: { href: 'https://example.com/attrs', title: 'The attrs' } }] };
  const md = toMarkdown([para(node, t(' and '), attrs)]);
  assert.equal(md, '[the node](https://example.com/node "The node") and [the attrs](https://example.com/attrs "The attrs")\n');
});

test('a reference-style link writes its title in the definition, and reads it back', () => {
  const doc = [
    para(linked('the map', 'https://example.com/map', 'Opens the "map"'), t(' and '), linked('the plain one', 'https://example.com/plain')),
    para(t('Again: '), linked('map', 'https://example.com/map', 'Opens the "map"'), t(', and '), linked('retitled', 'https://example.com/map', 'Other')),
  ];
  const md = toMarkdown(doc, { links: 'reference' });
  assert.equal(
    md,
    '[the map][1] and [the plain one][2]\n\nAgain: [map][1], and [retitled][3]\n\n' +
      '[1]: https://example.com/map "Opens the \\"map\\""\n[2]: https://example.com/plain\n[3]: https://example.com/map "Other"\n',
  );
  assert.deepEqual(
    linksOf(fromMarkdown(md)).map((l) => [l.words, l.title]),
    [['the map', 'Opens the "map"'], ['the plain one', undefined], ['map', 'Opens the "map"'], ['retitled', 'Other']],
  );
});

test('a title is written in Markdown only: plain text keeps the words and the address', () => {
  const out = toPlainText([para(linked('the map', 'https://example.com/map', 'Opens the map'))]);
  assert.match(out, /the map \(https:\/\/example\.com\/map\)/);
  assert.doesNotMatch(out, /Opens the map/);
});

test('with a width, a line never breaks inside a link\'s title, so it reads back with its spaces', () => {
  const title = 'A long title with many words in it';
  const md = toMarkdown([para(t('Some words before '), linked('the map', 'https://example.com/map', title), t(' and some words after it.'))], { width: 30 });
  assert.ok(md.includes(`"${title}")`), md);
  assert.deepEqual(linksOf(fromMarkdown(md)).map((l) => l.title), [title]);
});
