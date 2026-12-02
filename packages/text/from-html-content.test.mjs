// SPDX-License-Identifier: Apache-2.0
// readHtml reads a saved web page's article only: its navigation, header, footer, link sidebar,
// cookie banner, share buttons and hidden parts are left out with one notice counting them by
// kind, and { wholePage: true } keeps the whole page as before. Synthetic pages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { PAGE_PARTS_LEFT_OUT, readHtml } from './index.js';

const t = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [t(value)] });
const valid = (blocks) => assert.deepEqual(validate({ blocks }), { ok: true });

const ONE = 'A slow dough wants a cool kitchen, a wet hand and a long night, so start it after dinner.';
const TWO = 'In the morning the dough has doubled, smells sour and holds a dent when you press it.';
const THREE = 'Shape it gently, keep the skin tight, and let it rise in a floured basket for an hour.';

const BLOG = `<!doctype html>
<html><head><title>Slow bread | Crumb blog</title></head>
<body>
<nav><a href="/">Home</a> <a href="/posts">Posts</a> <a href="/about">About</a></nav>
<header class="site-header"><p>Crumb blog</p></header>
<div class="cookie-banner"><p>We use cookies to count visits.</p><button>Accept</button></div>
<article>
<h1>Slow bread</h1>
<p>${ONE}</p>
<p>${TWO}</p>
<div class="share-buttons"><a href="https://example.com/share">Share this post</a></div>
<h2>Proving</h2>
<p>${THREE}</p>
<p hidden>Draft note to self.</p>
</article>
<aside><h3>More</h3><ul><li><a href="/rye">A post about rye bread</a></li><li><a href="/spelt">A post about spelt bread</a></li></ul></aside>
<footer><p>Copyright Crumb blog</p></footer>
</body></html>`;

const ARTICLE = [
  { type: 'heading', level: 1, content: [t('Slow bread')] },
  para(ONE),
  para(TWO),
  { type: 'heading', level: 2, content: [t('Proving')] },
  para(THREE),
];

test('a blog page imports only its article, its title the h1 the <title> repeats, with one notice of what was left out', () => {
  const { blocks, notices, title } = readHtml(BLOG);
  assert.deepEqual(blocks, ARTICLE);
  valid(blocks);
  assert.equal(title, 'Slow bread');
  assert.deepEqual(notices, [
    {
      code: PAGE_PARTS_LEFT_OUT,
      path: '/blocks',
      line: 4,
      left: { cookie: 1, footer: 1, header: 1, hidden: 1, navigation: 1, share: 1, sidebar: 1 },
      fix: 'import with --whole-page to keep the whole page',
    },
  ]);
});

test('a page with no main or article reads the container of long text, and what lies outside it is left out', () => {
  const html = `<body>
<div class="top"><a href="/">Home</a> <a href="/shop">Shop</a></div>
<div class="post"><h1>Rye starter</h1><p>${ONE}</p><p>${TWO}</p><p>${THREE}</p></div>
<div class="promo">Bake with us on Sunday.</div>
</body>`;
  const { blocks, notices, title } = readHtml(html);
  assert.deepEqual(blocks, [{ type: 'heading', level: 1, content: [t('Rye starter')] }, para(ONE), para(TWO), para(THREE)]);
  assert.equal(title, undefined);
  assert.deepEqual(notices.map((n) => [n.code, n.line, n.left]), [[PAGE_PARTS_LEFT_OUT, 2, { other: 2 }]]);
});

test('the one <main> is the article; a short page of plain blocks reads whole, with no notice', () => {
  const main = readHtml(`<header><h1>Site</h1></header><main><h1>Notes</h1><p>Kept.</p></main><footer>Bye</footer>`);
  assert.deepEqual(main.blocks, [{ type: 'heading', level: 1, content: [t('Notes')] }, para('Kept.')]);
  assert.deepEqual(main.notices[0].left, { footer: 1, header: 1 });
  const plain = readHtml('<h2>Plan</h2><div><p>one</p><p>two</p></div><p>three</p>');
  assert.deepEqual(plain.blocks, [{ type: 'heading', level: 2, content: [t('Plan')] }, para('one'), para('two'), para('three')]);
  assert.deepEqual(plain.notices, []);
});

test('{ wholePage: true } keeps every block of the page, as before, with no notice', () => {
  const { blocks, notices, title } = readHtml(BLOG, { wholePage: true });
  assert.equal(title, 'Slow bread | Crumb blog');
  assert.deepEqual(notices, []);
  valid(blocks);
  const words = JSON.stringify(blocks);
  for (const said of ['Posts', 'Crumb blog', 'We use cookies', 'Share this post', 'Draft note', 'A post about rye', 'Copyright']) assert.ok(words.includes(said), said);
  for (const block of ARTICLE) assert.ok(blocks.some((b) => JSON.stringify(b) === JSON.stringify(block)), JSON.stringify(block));
});
