// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone on a long doc: a fixed Back to top link and, with a contents list, Back to contents
// after each top-level section. Over 2,000 words the page has both, a short page neither, meta.backToTop true or false
// decides; both are plain links (no script added), hidden in print, and smooth scrolling is off under reduced motion.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BACK_TO_CONTENTS, BACK_TO_TOP_WORDS, backToTopParts, wantsBackToTop, withSectionLinks } from './render-back-to-top.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const words = (n) => Array.from({ length: n }, (_, i) => `ballast${i % 9}`).join(' ');
// A contents list, then `sections` h2 sections of `each` words, each with an h3 inside.
const docOf = (sections, each, meta, contents = true) => ({
  title: 'Canal pilot guide',
  // resume (render-resume.test.mjs) is off so the page holds only the theme script.
  meta: { resume: false, ...meta },
  blocks: [
    ...(contents ? [{ type: 'toc', items: Array.from({ length: sections }, (_, i) => ({ text: `Reach ${i}`, level: 2, anchor: `reach-${i}` })) }] : []),
    ...[].concat(...Array.from({ length: sections }, (_, i) => [
      { type: 'heading', level: 2, text: `Reach ${i}` },
      { type: 'paragraph', text: words(each) },
      { type: 'heading', level: 3, text: `Locks ${i}` },
      { type: 'paragraph', text: words(10) },
    ])),
  ],
});
const LONG = docOf(6, 490); // about 3,000 words
const SHORT = docOf(5, 90); // about 500 words

const page = (doc) => run(['render', '--format', 'html', '--standalone'], JSON.stringify(doc));
const count = (s, part) => s.split(part).length - 1;
const FIXED = '<a class="pd-back-top" href="#pd-top">Back to top</a>';

test('a 3,000-word page has the fixed Back to top link and Back to contents after each top-level section', () => {
  assert.equal(wantsBackToTop(LONG), true);
  const r = page(LONG);
  assert.equal(r.status, 0, r.stderr);
  const html = r.stdout;
  assert.equal(count(html, FIXED), 1, 'one fixed link');
  assert.equal(count(html, ' id="pd-top"'), 1, 'its anchor is on the page');
  assert.ok(html.indexOf(' id="pd-top"') < html.indexOf('<main>'), 'the anchor is above the doc');
  assert.ok(html.indexOf(FIXED) > html.indexOf('</main>'), 'the fixed link comes after the doc');
  assert.equal(count(html, '<nav id="pd-contents" class="bp-toc'), 1, 'the contents list is the target');
  assert.equal(count(html, BACK_TO_CONTENTS), 6, 'one per h2 section, none for the h3s');
  // Each link closes a section: the next thing is the next h2, or the end of the doc.
  const after = html.split(BACK_TO_CONTENTS).slice(1).map((s) => s.slice(0, 3));
  assert.deepEqual(after, ['<h2', '<h2', '<h2', '<h2', '<h2', '</d']);
  assert.ok(html.indexOf(BACK_TO_CONTENTS) > html.indexOf('Reach 0</h2>'), 'nothing before the first section');
  assert.equal([...html.matchAll(/<script>/g)].length, 1, 'no script added: the theme script only');
  assert.doesNotMatch(run(['render', '--format', 'html'], JSON.stringify(LONG)).stdout, /pd-back/, 'a fragment never gets them');
});

test('a 500-word page has neither; meta.backToTop false removes them, true adds them', () => {
  assert.equal(wantsBackToTop(SHORT), false);
  const short = page(SHORT);
  assert.equal(short.status, 0, short.stderr);
  assert.doesNotMatch(short.stdout, /pd-back|pd-top|pd-contents/);
  const off = page(docOf(6, 490, { backToTop: false }));
  assert.equal(off.status, 0, off.stderr);
  assert.doesNotMatch(off.stdout, /pd-back|pd-top|pd-contents/);
  const on = page(docOf(5, 90, { backToTop: true }));
  assert.equal(on.status, 0, on.stderr);
  assert.equal(count(on.stdout, FIXED), 1);
  assert.equal(count(on.stdout, BACK_TO_CONTENTS), 5);
  assert.equal(wantsBackToTop({ blocks: [{ type: 'paragraph', text: words(BACK_TO_TOP_WORDS) }] }), false, 'over 2,000, not at it');
  assert.equal(wantsBackToTop([{ type: 'paragraph', text: words(BACK_TO_TOP_WORDS + 1) }]), true, 'a bare block list counts too');
});

test('without a contents list a long page keeps the fixed link and gets no section links', () => {
  const r = page(docOf(6, 490, {}, false));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(count(r.stdout, FIXED), 1);
  assert.doesNotMatch(r.stdout, /pd-back-contents|pd-contents/);
  const body = '<div class="bp-paper-surface"><h2>A</h2><p>a</p></div>\n';
  assert.equal(withSectionLinks(body), body);
});

test('plain links with clear names, hidden in print, smooth scroll only without reduced motion', () => {
  const { style, top, end, script } = backToTopParts();
  assert.equal(script, '', 'no script: the links work with scripts off');
  assert.equal(end, FIXED);
  assert.equal(top, '<div id="pd-top"></div>');
  assert.match(BACK_TO_CONTENTS, /^<p class="pd-back-contents"><a href="#pd-contents">Back to contents<\/a><\/p>$/);
  assert.match(style, /@media print \{ \.pd-back-top, \.pd-back-contents \{ display: none !important; \} \}/);
  assert.match(style, /@media \(prefers-reduced-motion: no-preference\) \{ html \{ scroll-behavior: smooth; \} \}/);
  assert.match(style, /@media \(prefers-reduced-motion: reduce\) \{ html \{ scroll-behavior: auto; \} \}/);
  assert.doesNotMatch(style.replace(/@media \(prefers-reduced-motion: no-preference\) \{[^\n]*\n/, ''), /smooth/, 'smooth nowhere else');
  // Hidden for the first screen of scrolling only where the browser ties animations to scrolling; else always shown.
  assert.match(style, /@supports \(animation-timeline: scroll\(\)\) \{\n@keyframes pd-back-top-wait \{ from, to \{ visibility: hidden; opacity: 0; \} \}\n\.pd-back-top \{ animation: pd-back-top-wait linear backwards; animation-timeline: scroll\(root\); animation-range: 0 100vh; \}\n\}/);
  assert.match(style, /\.pd-back-top \{ position: fixed; right: 1rem; bottom: 1rem;/);
  const r = page(LONG);
  assert.ok(r.stdout.includes(style), 'the style is in the page');
});
