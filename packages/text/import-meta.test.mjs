// SPDX-License-Identifier: Apache-2.0
// Every importer here maps a source's title, language, author, date and tags to the same doc fields
// (import-meta.js). The CLI's importers (Markdown, notebooks, EPUB, Word, a web address) are held by
// packages/cli/import-meta.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromLatex, fromOrg, importMeta, readHtml } from './index.js';

const GUIDE = { title: 'Guide', meta: { lang: 'nb', author: 'Ada', date: '2026-12-02' } };
const facts = (doc) => ({ title: doc.title, meta: doc.meta });

test('one sample per format stating title Guide, Norwegian, author Ada and 2 December 2026 gives the same fields', () => {
  const org = fromOrg('#+TITLE: Guide\n#+LANGUAGE: Norwegian\n#+AUTHOR: Ada\n#+DATE: <2026-12-02 Wed>\n\nText.\n').doc;
  const tex = fromLatex('\\documentclass{article}\n\\usepackage[english,norsk]{babel}\n\\title{Guide}\n\\author{Ada}\n\\date{2 December 2026}\n\\begin{document}\nText.\n\\end{document}\n').doc;
  const html = readHtml('<html lang="nb"><head><title> Guide </title><meta name="author" content="Ada"><meta name="date" content="December 2, 2026"></head><body><p>Text.</p></body></html>');
  for (const [format, doc] of Object.entries({ org, tex, html })) assert.deepEqual(facts(doc), GUIDE, format);
});

test('a language name or tag becomes a BCP 47 tag; one it cannot read stays as written', () => {
  const lang = (v) => importMeta({ meta: { lang: v } }).meta.lang;
  assert.deepEqual(['Norwegian', 'norsk', 'Bokmål', 'nynorsk', 'English', 'en_us', 'NB-no', 'zh-hant-tw', 'sr-Latn'].map(lang), ['nb', 'nb', 'nb', 'nn', 'en', 'en-US', 'nb-NO', 'zh-Hant-TW', 'sr-Latn']);
  assert.equal(lang('Klingon dialect'), 'Klingon dialect');
});

test('a date that reads as a day becomes ISO 8601; a time, a year or anything else stays as written', () => {
  const date = (v) => importMeta({ meta: { date: v } }).meta.date;
  const days = ['2026-12-02', '2 December 2026', '2. Dec 2026', 'December 2, 2026', 'Dec. 2 2026', '<2026-12-02 Wed>', '[2026-12-02]'];
  assert.deepEqual(days.map(date), days.map(() => '2026-12-02'));
  for (const kept of ['2026-12-02T10:00:00Z', '2026', 'Winter 2026', '\\today', '31 February 2026', '2026-13-01']) assert.equal(date(kept), kept);
});

test('a source\'s own names move to the shared ones; tags become a list; other keys and order stay', () => {
  const doc = importMeta({ title: 'Guide', meta: { language: 'Norwegian', creator: 'Ada', keywords: 'docs, guide', draft: 'yes' }, blocks: [] });
  assert.deepEqual(doc, { title: 'Guide', meta: { lang: 'nb', author: 'Ada', tags: ['docs', 'guide'], draft: 'yes' }, blocks: [] });
  assert.deepEqual(importMeta({ meta: { author: ['Ada'] }, blocks: [] }).meta, { author: 'Ada' });
  assert.deepEqual(importMeta({ meta: { author: ['Ada', 'Bo'] }, blocks: [] }).meta, { author: ['Ada', 'Bo'] });
  // The doc's own key wins: language stays as written when lang is set too.
  assert.deepEqual(importMeta({ meta: { lang: 'en', language: 'Norwegian' } }).meta, { lang: 'en', language: 'Norwegian' });
  assert.deepEqual(importMeta({ meta: {}, blocks: [] }), { blocks: [] });
  assert.deepEqual(importMeta({ meta: { source: 'https://example.org/a.md' } }).meta, { source: 'https://example.org/a.md' });
});
