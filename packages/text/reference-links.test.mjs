import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toMarkdown, toPlainText } from './index.js';

const link = (text, href) => ({ type: 'text', value: text, marks: [{ type: 'link', attrs: { href } }] });
const para = (...content) => ({ type: 'paragraph', content });
const t = (value) => ({ type: 'text', value });

const doc = [
  para(t('Read '), link('the docs', 'https://example.com'), t(' and '), link('the guide', 'https://example.org/a b')),
  para(t('Again: '), link('docs', 'https://example.com'), t('.')),
];

test('two links to one address share [1]', () => {
  assert.equal(
    toMarkdown(doc, { links: 'reference' }),
    'Read [the docs][1] and [the guide][2]\n\nAgain: [docs][1].\n\n[1]: https://example.com\n[2]: https://example.org/a%20b\n',
  );
});

test('the default and inline write inline links', () => {
  assert.equal(toMarkdown(doc, { links: 'inline' }), toMarkdown(doc));
  assert.match(toMarkdown(doc), /\[the docs\]\(https:\/\/example\.com\)/);
});

/** How many link nodes the read blocks hold. */
const linkCount = (blocks) => JSON.stringify(blocks).split('"type":"link"').length - 1;

test('fromMarkdown reads the reference output back as the same links', () => {
  const md = toMarkdown(doc, { links: 'reference' });
  assert.match(md, /\]\[1\]/, 'the links are written as references');
  const inline = fromMarkdown(toMarkdown(doc));
  assert.equal(linkCount(inline), 3, 'the inline form reads back its three links');
  assert.deepEqual(fromMarkdown(md), inline);
});

test('a link block, an image and an action', () => {
  const md = toMarkdown(
    [
      { type: 'image', src: 'https://example.com/a.png', alt: 'A' },
      { type: 'action', label: 'Go', href: 'https://example.com' },
      para(link('docs', 'https://example.com')),
    ],
    { links: 'reference' },
  );
  assert.equal(md, '![A](https://example.com/a.png)\n\n[Go][1]\n\n[docs][1]\n\n[1]: https://example.com\n');
});

test('a doc with no links writes no definitions', () => {
  assert.equal(toMarkdown([para(t('Plain.'))], { links: 'reference' }), 'Plain.\n');
});

test('round-trip mode and a bad value throw; plain text ignores it', () => {
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', links: 'reference' }), TypeError);
  assert.equal(typeof toMarkdown(doc, { mode: 'round-trip', links: 'inline' }).markdown, 'string');
  for (const bad of ['refs', true, 1, null]) assert.throws(() => toMarkdown(doc, { links: bad }), TypeError, String(bad));
  assert.equal(toPlainText(doc, { links: 'reference' }), toPlainText(doc));
});
