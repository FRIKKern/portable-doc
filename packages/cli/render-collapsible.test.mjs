// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --collapsible <level>: each section at that level folds into a <details> whose
// summary holds the heading with its id, deeper headings staying inside; --open starts them open; meta.collapsible does
// the same without the flag; the one fixed script holds no doc text, adds Expand all and Collapse all, and opens the
// section around an #anchor; print opens all; other formats are unchanged.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FOLD_SCRIPT, FOLD_STYLE, foldLevel, foldSections, wireFolds } from './render-collapsible.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });
const page = (args, doc) => run(['--format', 'html', '--standalone', ...args], doc);
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const bodyOf = (html) => html.slice(html.indexOf('</head>'));

const DOC = {
  title: 'Harbour FAQ',
  blocks: [
    { type: 'paragraph', text: 'Questions from the quay.' },
    { type: 'heading', level: 2, text: 'Mooring fees' },
    { type: 'paragraph', text: 'Paid at the kiosk.' },
    { type: 'heading', level: 3, text: 'Winter rates' },
    { type: 'paragraph', text: 'Half price from November.' },
    { type: 'heading', level: 2, text: 'Tide gauge' },
    { type: 'paragraph', text: 'Read it at slack water.' },
  ],
};
// The renderer's markup for DOC with heading ids, as foldSections gets it.
const SURFACE = '<div class="bp-paper-surface"><p>Questions from the quay.</p><h2 id="mooring-fees">Mooring fees</h2><p>Paid at the kiosk.</p><h3 id="winter-rates">Winter rates</h3><p>Half price from November.</p><h2 id="tide-gauge">Tide gauge</h2><p>Read it at slack water.</p></div>\n';

test('level 2 wraps each h2 section in details, its heading and id in the summary, the h3 inside', () => {
  const { html, count } = foldSections(SURFACE, 2);
  assert.equal(count, 2);
  assert.equal(html, '<div class="bp-paper-surface"><p>Questions from the quay.</p><details class="pd-fold"><summary><h2 id="mooring-fees">Mooring fees</h2></summary><p>Paid at the kiosk.</p><h3 id="winter-rates">Winter rates</h3><p>Half price from November.</p></details><details class="pd-fold"><summary><h2 id="tide-gauge">Tide gauge</h2></summary><p>Read it at slack water.</p></details></div>\n');
  assert.match(foldSections(SURFACE, 2, true).html, /^<div class="bp-paper-surface"><p>Questions from the quay.<\/p><details class="pd-fold" open><summary>/);
  const three = foldSections(SURFACE, 3);
  assert.equal(three.count, 1);
  assert.match(three.html, /<details class="pd-fold"><summary><h3 id="winter-rates">Winter rates<\/h3><\/summary><p>Half price from November.<\/p><\/details><h2 id="tide-gauge">/, 'an h3 section ends at the next h2');
  assert.deepEqual(foldSections(SURFACE, 4), { html: SURFACE, count: 0 }, 'no heading at that level: unchanged');
  assert.equal(foldSections('<div class="bp-paper-surface"><h2>x</div>', 2).count, 0, 'markup it cannot follow: unchanged');
});

test('the level comes from the flag, else meta.collapsible 1 to 6', () => {
  assert.equal(foldLevel({ meta: { collapsible: 2 } }, undefined), 2);
  assert.equal(foldLevel({ meta: { collapsible: 2 } }, 3), 3);
  for (const v of [0, 7, 1.5, '2', true]) assert.equal(foldLevel({ meta: { collapsible: v } }, undefined), null, String(v));
  assert.equal(foldLevel([], undefined), null);
});

test('the script is fixed, safe inline, and print opens every section', () => {
  assert.doesNotMatch(FOLD_SCRIPT, /<\/script|<!--/i);
  assert.match(FOLD_SCRIPT, /beforeprint/);
  assert.match(FOLD_STYLE, /@media print \{ \.pd-fold::details-content \{ content-visibility: visible;/);
  assert.match(FOLD_STYLE, /@media print \{ \.pd-fold-tools \{ display: none !important; \}/);
});

const fakePage = async (body, hash = '') => {
  const { JSDOM } = await import('jsdom');
  return new JSDOM(`<!doctype html><body>${body}</body>`, { url: `https://example.org/faq.html${hash}` }).window;
};

test('in the page: Expand all and Collapse all above the first section, and an #anchor opens its section', async () => {
  const win = await fakePage(`<nav><a href="#winter-rates">Winter rates</a></nav>${foldSections(SURFACE, 2).html}`, '#tide-gauge');
  const doc = win.document;
  wireFolds(doc, win);
  const folds = [...doc.querySelectorAll('details.pd-fold')];
  assert.deepEqual(folds.map((d) => d.open), [false, true], 'the address\'s #tide-gauge opened its section');
  const tools = doc.querySelector('.pd-fold-tools');
  assert.equal(tools.nextElementSibling, folds[0]);
  const [expand, collapse] = tools.querySelectorAll('button');
  assert.deepEqual([expand.textContent, collapse.textContent], ['Expand all', 'Collapse all']);
  collapse.click();
  assert.deepEqual(folds.map((d) => d.open), [false, false]);
  doc.querySelector('nav a').click();
  assert.equal(folds[0].open, true, 'a link to the h3 inside opened its section');
  expand.click();
  assert.deepEqual(folds.map((d) => d.open), [true, true]);
  collapse.click();
  win.dispatchEvent(new win.Event('beforeprint'));
  assert.deepEqual(folds.map((d) => d.open), [true, true], 'print opens all');
  win.dispatchEvent(new win.Event('afterprint'));
  assert.deepEqual(folds.map((d) => d.open), [false, false], 'and closes them after');
});

// The CLI cases render real pages, so they need the React build (npm run react:build), as CI has.
test('render --standalone --collapsible 2 folds the h2 sections; --open starts them open; meta.collapsible 2 does the same', () => {
  const r = page(['--collapsible', '2'], DOC);
  assert.equal(r.status, 0, r.stderr);
  const body = bodyOf(r.stdout);
  assert.equal(body.match(/<details class="pd-fold">/g)?.length, 2);
  assert.match(body, /<details class="pd-fold"><summary><h2 id="mooring-fees">Mooring fees<\/h2><\/summary><p[^>]*>Paid at the kiosk.<\/p><h3 id="winter-rates">/);
  const script = scriptsOf(r.stdout).at(-1);
  assert.ok(script.includes(FOLD_SCRIPT), 'the fold script is on the page');
  for (const words of ['Mooring', 'Winter', 'Tide', 'quay', 'Harbour']) assert.ok(!script.includes(words), `no doc text in the script: ${words}`);
  assert.equal(bodyOf(page(['--collapsible', '2', '--open'], DOC).stdout).match(/<details class="pd-fold" open>/g)?.length, 2);
  const meta = page([], { ...DOC, meta: { collapsible: 2 } });
  assert.equal(meta.status, 0, meta.stderr);
  const main = (html) => html.slice(html.indexOf('<main>'), html.indexOf('</main>'));
  assert.equal(main(meta.stdout), main(r.stdout), 'meta.collapsible 2 is the flag');
  assert.ok(scriptsOf(meta.stdout).at(-1).includes(FOLD_SCRIPT));
  assert.doesNotMatch(bodyOf(page([], DOC).stdout), /pd-fold/, 'off without either');
});

test('other formats are unchanged, and the flags need --format html --standalone', () => {
  for (const format of ['markdown', 'text']) {
    const folded = run(['--format', format], { ...DOC, meta: { collapsible: 2 } });
    assert.equal(folded.status, 0, folded.stderr);
    assert.equal(folded.stdout, run(['--format', format], DOC).stdout, format);
    assert.doesNotMatch(folded.stdout, /<details/);
  }
  for (const [args, words] of [[['--format', 'html', '--collapsible', '2'], '--collapsible is for --format html --standalone'], [['--format', 'markdown', '--open'], '--open is for --format html --standalone']]) {
    const r = run(args, DOC);
    assert.equal(r.status, 2);
    assert.ok(r.stderr.includes(words), r.stderr);
  }
});
