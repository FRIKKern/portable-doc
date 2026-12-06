// Markdown keeps a link's title both ways: toMarkdown writes a link mark's or node's title after its
// address, [words](url "title"), escaped so it reads back as written, and in the definition of a
// reference-style link; fromMarkdown reads a written title into the link's title.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown } from './index.js';

const MAP = 'https://example.com/map';
const para = (title) => [{ type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'text', value: 'the map', marks: [{ type: 'link', href: MAP, ...(title === undefined ? {} : { title }) }] }, { type: 'text', value: '.' }] }];

/** Each link of the blocks read back, as { href, title, words }. */
function linksOf(blocks) {
  const out = [];
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== 'object') return;
    if (x.type === 'link') out.push({ href: x.href, title: x.title, words: (x.children ?? []).map((c) => c.value ?? '').join('') });
    for (const m of x.marks ?? []) if (m?.type === 'link') out.push({ href: m.href, title: m.title, words: x.value });
    walk(x.content);
    walk(x.children);
  };
  walk(blocks);
  return out;
}

test('a link mark with a title writes [words](url "title") and reads back with the same title', () => {
  const md = toMarkdown(para('Opens the map'));
  assert.equal(md, `See [the map](${MAP} "Opens the map").\n`);
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: MAP, title: 'Opens the map', words: 'the map' }]);
});

test('a title holding " and ) is escaped inside the quotes and round-trips', () => {
  const title = 'Say "hi" (now) & \\ go';
  const md = toMarkdown(para(title));
  assert.equal(md, `See [the map](${MAP} "Say \\"hi\\" \\(now\\) \\& \\\\ go").\n`);
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: MAP, title, words: 'the map' }]);
});

test('a link without a title, or with a blank one, writes no quotes', () => {
  assert.equal(toMarkdown(para()), `See [the map](${MAP}).\n`);
  assert.equal(toMarkdown(para('  ')), `See [the map](${MAP}).\n`);
  assert.equal(linksOf(fromMarkdown(toMarkdown(para())))[0].title, undefined);
});

test('a link node keeps its title too', () => {
  const md = toMarkdown([{ type: 'paragraph', content: [{ type: 'link', href: MAP, title: 'Opens the map', children: [{ type: 'text', value: 'the map' }] }] }]);
  assert.equal(md, `[the map](${MAP} "Opens the map")\n`);
});

test('a reference-style link writes its title in the definition, and one address with two titles takes two numbers', () => {
  const md = toMarkdown(para('Opens the map'), { links: 'reference' });
  assert.equal(md, `See [the map][1].\n\n[1]: ${MAP} "Opens the map"\n`);
  assert.deepEqual(linksOf(fromMarkdown(md)), [{ href: MAP, title: 'Opens the map', words: 'the map' }]);
  const two = [...para('First'), ...para('Second'), ...para('First')];
  const out = toMarkdown(two, { links: 'reference' });
  assert.match(out, new RegExp(`\\[1\\]: ${MAP} "First"\\n\\[2\\]: ${MAP} "Second"\\n$`));
  assert.deepEqual(linksOf(fromMarkdown(out)).map((l) => l.title), ['First', 'Second', 'First']);
});

test('fromMarkdown reads a written title, inline or in a definition, and leaves it out when there is none', () => {
  assert.deepEqual(linksOf(fromMarkdown(`[a](${MAP} "One") [b](${MAP} 'Two') [c][x] [d](${MAP})\n\n[x]: ${MAP} (Three)\n`)).map((l) => l.title), ['One', 'Two', 'Three', undefined]);
});
