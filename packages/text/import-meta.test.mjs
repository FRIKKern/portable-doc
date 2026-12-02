// SPDX-License-Identifier: Apache-2.0
// importMeta: one mapping of a source's metadata to title, meta.lang, meta.author, meta.date, meta.tags and
// meta.source, as every importer uses it. The samples are synthetic.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromOrg, importMeta, isoDate, langTag, pageMeta } from './index.js';

const GUIDE = { title: 'Guide', meta: { lang: 'nb', author: 'Ada', date: '2026-12-02', tags: ['docs'] } };

test('a source\'s own words for the same facts give the same fields', () => {
  assert.deepEqual(importMeta({ title: ' Guide ', language: 'Norwegian', author: 'Ada', date: '2 December 2026', tags: 'docs' }), GUIDE);
  assert.deepEqual(importMeta({ title: 'Guide', lang: 'nb', authors: [{ name: 'Ada' }], date: 'December 2, 2026', keywords: ['docs'] }), GUIDE);
  assert.deepEqual(importMeta({ title: 'Guide', lang: 'NB', creator: ['Ada'], date: '<2026-12-02 Wed>', tags: ['docs'] }), GUIDE);
});

test('lang is a language tag: its case set, a known name as its tag, anything else as written', () => {
  assert.deepEqual(['nb_no', 'EN-us', 'zh-hant-tw', 'Norwegian', 'nynorsk', 'Klingon'].map(langTag), ['nb-NO', 'en-US', 'zh-Hant-TW', 'nb', 'nn', 'Klingon']);
});

test('date is ISO 8601 when it reads as a day, else kept as written', () => {
  assert.equal(isoDate('2026-12-02'), '2026-12-02');
  assert.equal(isoDate('2026-12-02T10:30:00Z'), '2026-12-02T10:30:00Z');
  assert.equal(isoDate('Wed, 2 Dec 2026'), '2026-12-02');
  assert.equal(isoDate('2nd December 2026'), '2026-12-02');
  assert.equal(isoDate('2026/12/2'), '2026-12-02');
  assert.equal(isoDate('[2026-12-02 Wed 9:05]'), '2026-12-02T09:05');
  assert.equal(isoDate('31 February 2026'), '31 February 2026');
  assert.equal(isoDate('winter 2026'), 'winter 2026');
});

test('author is a string or a list, tags a list, empty fields left out, other keys kept as written', () => {
  assert.deepEqual(importMeta({ author: ['Ada', ' Bo '], tags: 'a, b,', draft: true, note: '', weight: 3 }), { meta: { author: ['Ada', 'Bo'], tags: ['a', 'b'], draft: true, note: '', weight: 3 } });
  assert.deepEqual(importMeta({ title: '', author: [], tags: [], lang: undefined }), {});
  assert.deepEqual(importMeta({ lang: 'en', language: 'Norwegian' }), { meta: { lang: 'en', language: 'Norwegian' } });
  assert.deepEqual(importMeta({ source: ' https://example.org/a.md ' }), { meta: { source: 'https://example.org/a.md' } });
  assert.deepEqual(importMeta(importMeta({ title: 'Guide', language: 'Norwegian', date: '2 December 2026' }).meta), { meta: { lang: 'nb', date: '2026-12-02' } });
});

test('an HTML head gives lang, author, date and keywords; the body is not read', () => {
  const page = '<html lang="nb"><head><meta charset="utf-8"><meta name="Author" content="Ada"><meta property="article:published_time" content="2026-12-02">'
    + '<meta name="keywords" content="docs, guide"></head><body><meta name="author" content="Bo"></body></html>';
  assert.deepEqual(pageMeta(page), { lang: 'nb', author: 'Ada', date: '2026-12-02', tags: 'docs, guide' });
  assert.deepEqual(pageMeta('<meta http-equiv="content-language" content="nb"><p>x</p>'), { lang: 'nb' });
  assert.deepEqual(pageMeta('<html lang="not a tag"><p>x</p>'), {});
});

test('Org keywords map the same way: #+LANGUAGE, #+AUTHOR, an Org timestamp as #+DATE, #+FILETAGS', () => {
  const { doc } = fromOrg('#+TITLE: Guide\n#+LANGUAGE: nb\n#+AUTHOR: Ada\n#+DATE: <2026-12-02 Wed>\n#+FILETAGS: :docs:\n\nText\n');
  assert.deepEqual({ title: doc.title, meta: doc.meta }, GUIDE);
});
