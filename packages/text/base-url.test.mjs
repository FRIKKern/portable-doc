import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

const link = (text, href) => ({ type: 'text', value: text, marks: [{ type: 'link', attrs: { href } }] });
const t = (value) => ({ type: 'text', value });

const doc = [
  {
    type: 'paragraph',
    content: [t('See '), link('a', './a.json'), t(', '), link('b', '../b.json#x'), t(', '), link('top', '#top'), t(' and '), link('x', 'https://x.org/'), t('.')],
  },
  { type: 'image', src: '/img/c.png', alt: 'C' },
  { type: 'action', label: 'Go', href: '?tab=2' },
  { type: 'video', src: './v.mp4' },
  { type: 'card', slots: { media: [{ src: './card.png', alt: 'Card' }] } },
];
const baseUrl = 'https://docs.example.com/guide/';
const has = (out, ...parts) => parts.forEach((p) => assert.ok(out.includes(p), `expected ${JSON.stringify(p)} in\n${out}`));

test('toMarkdown writes each relative address full, and leaves #anchors and full addresses alone', () => {
  const out = toMarkdown(doc, { baseUrl });
  has(
    out,
    '[a](https://docs.example.com/guide/a.json)',
    '[b](https://docs.example.com/b.json#x)',
    '[top](#top)',
    '[x](https://x.org/)',
    '![C](https://docs.example.com/img/c.png)',
    '[Go](https://docs.example.com/guide/?tab=2)',
    '[Video](https://docs.example.com/guide/v.mp4)',
    '![Card](https://docs.example.com/guide/card.png)',
  );
  assert.doesNotMatch(out, /\]\((?:\.|\/|\?)/);
});

test('toMarkdown reference links number the full addresses', () => {
  const out = toMarkdown(doc, { baseUrl, links: 'reference' });
  has(out, '[1]: https://docs.example.com/guide/a.json', '[2]: https://docs.example.com/b.json#x', '[3]: #top', '[4]: https://x.org/');
});

test('toPlainText writes full addresses inline and in link notes', () => {
  has(
    toPlainText(doc, { baseUrl }),
    'a (https://docs.example.com/guide/a.json)',
    'b (https://docs.example.com/b.json#x)',
    'x (https://x.org/)',
    'Image: C (https://docs.example.com/img/c.png)',
    'Go (https://docs.example.com/guide/?tab=2)',
    'Video (https://docs.example.com/guide/v.mp4)',
  );
  assert.ok(!toPlainText(doc, { baseUrl }).includes('#top'));
  const notes = toPlainText(doc, { baseUrl, links: 'notes' });
  has(notes, 'a [1]', '[1] https://docs.example.com/guide/a.json', '[2] https://docs.example.com/b.json#x', '[3] https://x.org/', '[4] https://docs.example.com/guide/?tab=2');
  assert.ok(!notes.includes('#top'));
});

test('without baseUrl relative addresses are written as the doc holds them', () => {
  has(toMarkdown(doc), '[a](./a.json)', '![C](/img/c.png)');
  has(toPlainText(doc), 'a (./a.json)', 'Go (?tab=2)');
});

test('a baseUrl that is not an absolute http or https address is a TypeError', () => {
  for (const bad of ['docs/', '/guide/', 'ftp://x.org/', 42, '']) {
    assert.throws(() => toMarkdown(doc, { baseUrl: bad }), TypeError);
    assert.throws(() => toPlainText(doc, { baseUrl: bad }), TypeError);
  }
});

test('round-trip mode refuses a baseUrl', () => {
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', baseUrl }), /round-trip mode cannot take a baseUrl/);
});
