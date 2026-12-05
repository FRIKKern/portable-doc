// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone on a long doc: a fixed "Back to top" link and a "Back to contents" link closing
// each top-level section. Over 2,000 words the page has them, a short page does not, meta.backToTop false removes
// them; both are plain links with no script, print hides them, and smooth scrolling is only for readers who welcome motion.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BACK_TO_CONTENTS, BACK_TO_TOP_STYLE, BACK_TO_TOP_WORDS, backToTopParts, markSections, wantsBackToTop } from './render-back-to-top.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const words = (n) => Array.from({ length: n }, (_, i) => `ferry${i % 9}`).join(' ');
const SECTIONS = ['Crossings', 'Tickets', 'Weather'];
// A title, a contents list, then three top-level sections, each with a subsection; `each` words per paragraph.
const docOf = (each, meta) => ({
  title: 'Ferry guide',
  ...(meta ? { meta } : {}),
  blocks: [
    { type: 'heading', level: 1, text: 'Ferry guide' },
    { type: 'toc', items: SECTIONS.map((s) => ({ text: s, level: 2, anchor: s.toLowerCase() })) },
  ].concat(SECTIONS.flatMap((s) => [
    { type: 'heading', level: 2, text: s },
    { type: 'paragraph', text: words(each) },
    { type: 'heading', level: 3, text: `${s} detail` },
    { type: 'paragraph', text: words(each) },
  ])),
});
const LONG = docOf(500); // about 3,000 words
const SHORT = docOf(80); // about 500 words

const page = (doc) => {
  const r = run(['render', '--format', 'html', '--standalone'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
const count = (html, s) => html.split(s).length - 1;
// The page theme styles a .pd-contents class of its own, so the check looks for the id.
const NONE = /pd-back|pd-top|id="pd-contents"/;
const FIXED = '<a class="pd-back-to-top" href="#pd-top"><span aria-hidden="true">&#8593;</span> Back to top</a>';

test('a 3,000-word page has the fixed Back to top link and a Back to contents link after each top-level section', () => {
  assert.equal(wantsBackToTop(LONG), true);
  const html = page(LONG);
  const body = html.slice(html.indexOf('</head>'));
  assert.equal(count(body, FIXED), 1, 'one fixed link, its words its name');
  assert.ok(body.includes('<span id="pd-top"></span>\n') && body.indexOf('<span id="pd-top">') < body.indexOf('\n<main>\n'), 'the top anchor is before the doc');
  assert.ok(body.indexOf('\n</main>\n') < body.indexOf(FIXED), 'the fixed link is after the doc');
  assert.ok(html.includes(BACK_TO_TOP_STYLE), 'its stylesheet is in <head>');
  assert.equal(count(html, '<nav id="pd-contents" class="bp-toc">'), 1, 'the contents list is the target');
  assert.equal(count(html, BACK_TO_CONTENTS), 3, 'one per top-level section, none per subsection');
  assert.ok(html.includes(`${BACK_TO_CONTENTS}<h2 id="tickets">`) && html.includes(`${BACK_TO_CONTENTS}<h2 id="weather">`), 'each closes the section before the next');
  assert.ok(html.includes(`${BACK_TO_CONTENTS}</div>\n</main>`), 'the last closes the doc');
  assert.doesNotMatch(html, /<script>[^<]*pd-back/, 'no script: the links work with scripts off');
  assert.doesNotMatch(run(['render', '--format', 'html'], JSON.stringify(LONG)).stdout, /pd-back|id="pd-contents"/, 'a fragment never gets them');
});

test('a 500-word page has neither; meta.backToTop false removes them, true adds them', () => {
  assert.equal(wantsBackToTop(SHORT), false);
  assert.doesNotMatch(page(SHORT), NONE);
  assert.equal(wantsBackToTop(docOf(500, { backToTop: false })), false);
  assert.doesNotMatch(page(docOf(500, { backToTop: false })), NONE);
  assert.equal(count(page(docOf(80, { backToTop: true })), BACK_TO_CONTENTS), 3);
  assert.equal(wantsBackToTop(docOf(80, { backToTop: 'yes' })), false, 'only true turns it on');
  assert.equal(BACK_TO_TOP_WORDS, 2000);
});

test('print hides both, reduced motion gets no smooth scroll, and with no scroll-linked CSS the fixed link shows', () => {
  const css = backToTopParts().style;
  assert.match(css, /@media print \{ \.pd-back-to-top, \.pd-back-to-contents \{ display: none !important; \} \}/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{ html \{ scroll-behavior: smooth; \} \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ html \{ scroll-behavior: auto; \} \}/);
  assert.equal(count(css, 'scroll-behavior: smooth'), 1, 'smooth only under no-preference');
  const outside = css.replace(/@supports \(animation-timeline: scroll\(\)\) \{[\s\S]*?\n\}\n/, '');
  assert.doesNotMatch(outside, /visibility|display: none;|opacity/, 'hidden only where the browser shows it on scroll');
  assert.doesNotMatch(backToTopParts().end, / hidden/);
  assert.equal(backToTopParts().script, '');
});

test('markSections: no contents list leaves the html as it was; nested headings and a lone title do not count', () => {
  const plain = '<div class="bp-paper-surface"><h2 id="a">A</h2><p>x</p></div>\n';
  assert.equal(markSections(plain), plain);
  const nested = '<div class="bp-paper-surface"><h1>T</h1><nav class="bp-toc"><ol></ol></nav><h2>A</h2><div class="bp-callout"><h2>In</h2><br></div><img src="x.png"><h2>B</h2><p>y</p></div>\n';
  assert.equal(markSections(nested), `<div class="bp-paper-surface"><h1>T</h1><nav id="pd-contents" class="bp-toc"><ol></ol></nav><h2>A</h2><div class="bp-callout"><h2>In</h2><br></div><img src="x.png">${BACK_TO_CONTENTS}<h2>B</h2><p>y</p>${BACK_TO_CONTENTS}</div>\n`);
  const titled = '<div class="bp-paper-surface"><nav class="bp-toc"></nav><h1>T</h1><h2>A</h2><h2>B</h2></div>';
  assert.equal(count(markSections(titled), BACK_TO_CONTENTS), 2, 'the lone h1 gives way to the h2 sections');
  const broken = '<div class="bp-paper-surface"><nav class="bp-toc"></nav><h2>A</h2></div></div>';
  assert.equal(markSections(broken), broken, 'markup the walk cannot follow is left alone');
});
