// SPDX-License-Identifier: Apache-2.0
// One mapping for every importer's title and meta (import-meta.js): each format's sample states the
// same facts, title Guide, Norwegian, author Ada, 2 December 2026, in its own words, and each gives
// the same doc fields. The CLI's importers (Markdown, HTML, notebooks, EPUB, ...) are held to it in
// packages/cli/import-meta.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isoDate, langTag } from './import-meta.js';
import { fromAsciiDoc, fromLatex, fromOrg, fromRst, htmlMeta, importMeta } from './index.js';

const SAME = { title: 'Guide', meta: { lang: 'nb', author: 'Ada', date: '2026-12-02' } };
const fields = (doc) => ({ title: doc.title, meta: Object.fromEntries(['lang', 'author', 'date'].map((k) => [k, doc.meta?.[k]])) });

const SAMPLES = {
  org: () => fromOrg(['#+TITLE: Guide', '#+AUTHOR: Ada', '#+DATE: <2026-12-02 Wed>', '#+LANGUAGE: nb', '', 'Body.'].join('\n')).doc,
  rst: () => fromRst(['Guide', '=====', '', ':author: Ada', ':date: 02.12.2026', ':language: Norwegian', '', 'Body.'].join('\n')).doc,
  asciidoc: () => fromAsciiDoc(['= Guide', 'Ada <ada@example.org>', ':revdate: December 2, 2026', ':lang: nb', '', 'Body.'].join('\n')).doc,
  latex: () => fromLatex(['\\documentclass{article}', '\\usepackage[english,norsk]{babel}', '\\title{Guide}', '\\author{Ada}', '\\date{2 December 2026}', '\\begin{document}', 'Body.', '\\end{document}'].join('\n')).doc,
};

for (const [format, read] of Object.entries(SAMPLES)) {
  test(`${format}: title Guide, meta.lang nb, meta.author Ada and meta.date 2026-12-02`, () => {
    assert.deepEqual(fields(read()), SAME);
  });
}

test('a language name or tag reads as a BCP 47 tag; one it does not know stays as written', () => {
  assert.deepEqual(['Norwegian', 'norsk', 'Bokmål', 'nynorsk', 'NB', 'en_us', 'zh-hant-tw', 'english', 'Klingon'].map(langTag), ['nb', 'nb', 'nb', 'nn', 'nb', 'en-US', 'zh-Hant-TW', 'en', 'Klingon']);
});

test('a date reads as ISO 8601 when it is one; an ISO date-time, a year alone and a day that is not are kept as written', () => {
  const said = ['2 December 2026', '2. desember 2026', 'December 2, 2026', 'Dec 2nd 2026', '02.12.2026', '2026/12/02', '<2026-12-02 Wed>', '[2026-12-02 Wed 09:30]', '2026-12-02T09:30:00Z', '2026', '31 February 2026', 'soon'];
  assert.deepEqual(said.map(isoDate), ['2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02T09:30', '2026-12-02T09:30:00Z', '2026', '31 February 2026', 'soon']);
});

test('importMeta: aliases under the one name, author one string or a list, tags a list, any other key as it was', () => {
  const doc = importMeta({ title: '  Guide ', meta: { language: 'Norwegian', authors: [{ name: 'Ada' }, 'Grace'], keywords: 'docs, guide', product: 'Garden', source: 'https://example.org/guide' }, blocks: [] });
  assert.deepEqual(doc, { title: 'Guide', meta: { lang: 'nb', author: ['Ada', 'Grace'], tags: ['docs', 'guide'], product: 'Garden', source: 'https://example.org/guide' }, blocks: [] });
  assert.deepEqual(importMeta({ meta: { creator: ['Ada'], lang: 'nb', language: 'Norsk' }, blocks: [] }).meta, { author: 'Ada', lang: 'nb', language: 'Norsk' }, 'an alias whose name is taken keeps its own');
  assert.deepEqual(importMeta({ blocks: [] }), { blocks: [] });
});

test('htmlMeta reads the head: <html lang>, author, a published date and keywords; not the body', () => {
  const page = '<html lang="nb"><head><title>Guide</title><meta name="author" content="Ada"><meta property="article:published_time" content="2026-12-02"><meta name="keywords" content="docs, guide"></head><body><meta name="author" content="Not Ada"></body></html>';
  assert.deepEqual(htmlMeta(page), { lang: 'nb', author: 'Ada', date: '2026-12-02', tags: 'docs, guide' });
  assert.deepEqual(htmlMeta('<p>No head</p>'), {});
});
