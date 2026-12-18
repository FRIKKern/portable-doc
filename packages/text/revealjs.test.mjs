// SPDX-License-Identifier: Apache-2.0
// toRevealJs: reveal.js sections cut as the slides writer cuts a doc, vertical slides for the
// headings one level below, speaker notes in <aside class="notes">, and every word escaped.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toRevealJs } from './index.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const p = (...content) => ({ type: 'paragraph', content });
const link = (href) => [{ type: 'link', attrs: { href } }];
/** Each <section>'s depth (1 a slide, 2 a vertical slide in one), in order. */
function sections(out) {
  const found = [];
  let depth = 0;
  for (const [tag] of out.matchAll(/<\/?section>/g)) {
    if (tag === '</section>') depth--;
    else found.push(++depth);
  }
  assert.equal(depth, 0, 'every <section> closed');
  return found;
}

const DOC = {
  title: 'Garden talk',
  blocks: [
    p(t('Why we dig.')),
    h(2, 'Soil'),
    { type: 'list', items: [[t('clay')], [t('sand')]] },
    h(2, 'Beds'),
    p(t('Two kinds.')),
    h(3, 'Raised'),
    { type: 'code', lang: 'python', value: 'bed = Bed(1 < 2)\n' },
    h(3, 'Sunken'),
    { type: 'callout', tone: 'info', title: 'Notes', content: [t('Ask who grows beans.')] },
    { type: 'callout', tone: 'warning', title: 'Frost', content: [t('Cover at night.')] },
  ],
};

test('a doc with an intro, two sections (one with two subsections) and a notes callout writes a title slide, two sections, the second holding three vertical slides, and an aside', () => {
  const out = toRevealJs(DOC);
  assert.match(out, /^<div class="slides">\n<section>\n<h1>Garden talk<\/h1>\n<p[^>]*>Why we dig\.<\/p>\n<\/section>\n/);
  assert.deepEqual(sections(out), [1, 1, 1, 2, 2, 2], 'title, Soil, Beds holding its intro, Raised and Sunken');
  assert.match(out, /<section>\n<section>\n<h2>Beds<\/h2>[\s\S]*?<\/section>\n<section>\n<h3>Raised<\/h3>\n<pre><code class="language-python" data-trim>bed = Bed\(1 &lt; 2\)<\/code><\/pre>\n<\/section>\n<section>\n<h3>Sunken<\/h3>/);
  assert.match(out, /<aside class="notes">\n<p[^>]*>Ask who grows beans\.<\/p>\n<\/aside>/);
  assert.match(out, /<strong>Warning — Frost<\/strong>/, 'another callout keeps its box and label');
  assert.ok(!out.includes('class="fragment"'), 'no fragments unless asked');
  assert.equal((toRevealJs(DOC, { fragments: true }).match(/<li class="fragment">/g) ?? []).length, 2);
  assert.equal(toRevealJs({ blocks: [h(1, 'Only')] }), '<div class="slides">\n<section>\n<h1>Only</h1>\n</section>\n</div>\n', 'no title slide with no title and nothing before the first heading');
});

test('standalone is one page loading a pinned reveal.js with its notes and highlight plugins, in the doc language', () => {
  const out = toRevealJs({ ...DOC, title: 'A <b> talk', meta: { lang: 'nb' } }, { standalone: true });
  assert.match(out, /^<!doctype html>\n<html lang="nb">/);
  assert.match(out, /<title>A &lt;b&gt; talk<\/title>/);
  assert.match(out, /<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/reveal\.js@\d+\.\d+\.\d+\/dist\/reveal\.js"><\/script>/);
  assert.match(out, /plugins: \[RevealNotes, RevealHighlight\]/);
  assert.match(out, /<div class="reveal">\n<div class="slides">/);
  assert.match(toRevealJs({ meta: { lang: '"><x' }, blocks: [] }, { standalone: true }), /<html lang="en">/, 'a language that is no tag is left out');
});

test('words are escaped, unsafe addresses are words alone, and the doc notes are the last slide', () => {
  const out = toRevealJs({
    blocks: [
      h(2, '<script>alert(1)</script>'),
      p(t('click', link('javascript:alert(1)')), t(' and '), t('home', link('https://example.com/'))),
      { type: 'image', src: 'javascript:alert(1)', alt: 'x" onerror="y' },
      { type: 'code', lang: '"><script>', value: '</code></pre><script>z</script>' },
      p(t('Fact[1]')),
      { type: 'footnote', notes: [{ text: '<b>Source</b>' }] },
    ],
  });
  assert.ok(!/<script|onerror="|javascript:/i.test(out.replace(/&lt;script/g, '')), out);
  assert.ok(out.includes('<h2>&lt;script&gt;alert(1)&lt;/script&gt;</h2>'), out);
  assert.ok(out.includes('<a href="https://example.com/"'), 'a safe link is kept');
  assert.ok(out.includes('<pre><code data-trim>&lt;/code&gt;&lt;/pre&gt;&lt;script&gt;z&lt;/script&gt;</code></pre>'), 'a language that is no name is left out');
  assert.match(out, /<section>\n<ol class="footnotes">\n<li>&lt;b&gt;Source&lt;\/b&gt;<\/li>\n<\/ol>\n<\/section>\n<\/div>\n$/);
});

test('a 2 MB doc of markup as words, headings, lists, code and notes is written in under 1 s of CPU, every tag its own', () => {
  const evil = '<section><script>z</script></section> <aside class="notes"> & &amp; <li> ';
  const blocks = [];
  for (let i = 0, size = 0; size < 2e6; i++, size += 400) {
    blocks.push(
      h((i % 3) + 1, `${evil}${i}`),
      p(t(`${evil.repeat(2)} w${i}`), t(evil, link('javascript:x'))),
      { type: 'list', items: [[t(`${evil}${i}`)]] },
      { type: 'code', lang: 'js', value: `${evil}${i}` },
      { type: 'callout', title: 'Notes', content: [t(evil)] },
    );
  }
  const out = underBudget(1000, () => toRevealJs(blocks, { fragments: true }));
  const n = blocks.length / 5;
  assert.equal((out.match(/<script/g) ?? []).length, 0, 'no element the words made');
  assert.equal((out.match(/<aside class="notes">/g) ?? []).length, n, 'one aside a notes callout');
  assert.equal((out.match(/<li class="fragment">/g) ?? []).length, n, 'one item a list');
  assert.equal((out.match(/<section>/g) ?? []).length, (out.match(/<\/section>/g) ?? []).length);
  assert.ok(!/href="javascript/i.test(out), 'no unsafe address in an attribute');
});

test('code drops only its last line ends, and with fragments every item of every nested list is marked once', () => {
  const code = (value) => toRevealJs([{ type: 'code', lang: 'js', value }]);
  const pre = (s) => `<div class="slides">\n<section>\n<pre><code class="language-js" data-trim>${s}</code></pre>\n</section>\n</div>\n`;
  const empty = '<div class="slides">\n\n</div>\n';
  assert.deepEqual(
    ['', '\n\n\n', 'a\n', 'a\n\nb\n\n', 'a\r\n', 'a\n\r', 'a \n', '😀\n\n', 'x\n\n\n\ny'].map(code),
    [empty, empty, pre('a'), pre('a\n\nb'), pre('a\r'), pre('a\n\r'), pre('a '), pre('😀'), pre('x\n\n\n\ny')],
  );
  const item = (value, children) => ({ content: [t(value)], ...(children ? { children } : {}) });
  const doc = [
    { type: 'list', items: [item('a', [{ type: 'ordered-list', items: [item('b', [{ type: 'callout', title: 'Notes', content: [t('n')], slots: { body: [{ type: 'list', items: [item('c')] }] } }])] }]), item('<li>')] },
    { type: 'callout', tone: 'info', title: 'Tip', content: [t('t')], slots: { body: [{ type: 'list', items: [item('d')] }] } },
  ];
  const out = toRevealJs(doc, { fragments: true });
  assert.deepEqual(out.match(/<li[^>]*>/g), Array(5).fill('<li class="fragment">'), out);
  assert.ok(out.includes('<li class="fragment">&lt;li&gt;</li>'), 'a doc\'s own <li> stays words');
  assert.equal(toRevealJs(doc), out.replaceAll('<li class="fragment">', '<li>'), 'fragments changes nothing but the items');
});

test('code ending in a long run of line ends, with another run inside it, is written in linear time', () => {
  const value = `x${'\n'.repeat(120_000)}x${'\n'.repeat(120_000)}`;
  const out = underBudget(250, () => toRevealJs([{ type: 'code', lang: 'js', value }]));
  assert.equal(out, `<div class="slides">\n<section>\n<pre><code class="language-js" data-trim>x${'\n'.repeat(120_000)}x</code></pre>\n</section>\n</div>\n`);
});
