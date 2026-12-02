// SPDX-License-Identifier: Apache-2.0
// importMeta is the one mapping every importer uses for a source's title, language, author, date,
// tags and origin; each text-package format stating the same facts gives the same doc fields.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromLatex, fromOrg, htmlMeta, importMeta, readHtml, readMarkdown } from './index.js';

// The facts every sample states: title Guide, language Norwegian, author Ada, date 2 December 2026.
const SAME = { title: 'Guide', meta: { lang: 'nb', author: 'Ada', date: '2026-12-02' } };
const fields = (doc) => ({ title: doc.title, meta: { lang: doc.meta?.lang, author: doc.meta?.author, date: doc.meta?.date } });

const SAMPLES = {
  markdown: () => importMeta(readMarkdown('---\ntitle: Guide\nlanguage: Norwegian\nauthor: Ada\ndate: 2 December 2026\n---\nText.\n').front.keys),
  html: () => {
    const page = '<!DOCTYPE html><html lang="nb"><head><title>Guide</title><meta name="author" content="Ada"><meta name="date" content="2026-12-02"></head><body><p>Text.</p></body></html>';
    return importMeta({ title: readHtml(page).title, ...htmlMeta(page) });
  },
  org: () => fromOrg('#+TITLE: Guide\n#+LANGUAGE: nb\n#+AUTHOR: Ada\n#+DATE: <2026-12-02 Wed>\n\nText.\n').doc,
  latex: () => fromLatex('\\documentclass{article}\n\\usepackage[norsk]{babel}\n\\title{Guide}\n\\author{Ada}\n\\date{2 December 2026}\n\\begin{document}\nText.\n\\end{document}\n').doc,
};

for (const [format, read] of Object.entries(SAMPLES)) {
  test(`${format}: title Guide, language Norwegian, author Ada and 2 December 2026 give title Guide, meta.lang nb, meta.author Ada, meta.date 2026-12-02`, () => {
    assert.deepEqual(fields(read()), SAME);
  });
}

test('a language name or tag in any case becomes a BCP 47 tag; a name with no tag stays as written', () => {
  const lang = (v) => importMeta({ lang: v }).meta.lang;
  assert.deepEqual(['Norwegian', 'norsk', 'NB', 'en_us', 'zh-hant-tw', 'nynorsk', 'Klingon'].map(lang), ['nb', 'nb', 'nb', 'en-US', 'zh-Hant-TW', 'nn', 'Klingon']);
});

test('a date that reads as one becomes ISO 8601; one that does not, or is no date, stays as written', () => {
  const date = (v) => importMeta({ date: v }).meta.date;
  const said = ['2 December 2026', 'December 2, 2026', 'Wed, 2 Dec 2026', '2026/12/02', '02.12.2026', '<2026-12-02 Wed>', '[2026-12-02 Wed 9:30]', '2026', '2026-12-02T10:00:00Z', '31 February 2026', 'Winter'];
  assert.deepEqual(said.map(date), ['2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02T09:30', '2026', '2026-12-02T10:00:00Z', '31 February 2026', 'Winter']);
});

test('aliases map to the one key, authors and tags as lists, source kept, other keys under meta in their order', () => {
  assert.deepEqual(importMeta({ title: 'Guide', authors: [{ name: 'Ada' }, 'Bo'], keywords: 'sea, tide', source: ' https://example.org/a ', draft: 'yes' }), {
    title: 'Guide',
    meta: { author: ['Ada', 'Bo'], tags: ['sea', 'tide'], source: 'https://example.org/a', draft: 'yes' },
  });
  assert.deepEqual(importMeta({ author: 'Ada', authors: 'Bo, Cy', creator: ['Di'] }).meta, { author: 'Ada', authors: 'Bo, Cy', creator: ['Di'] }, 'an alias whose key is given stays as it is');
  assert.deepEqual(importMeta({ title: '', author: [], lang: undefined }), {});
  assert.deepEqual(importMeta(undefined), {});
});

test('htmlMeta reads <html lang> and the head\'s <meta> author, date and keywords, not the body, and skips a lang that is no tag', () => {
  const page = '<html lang="en_gb"><head><meta property="article:published_time" content="2026-12-02T08:00:00Z"><meta name=keywords content="sea, tide"><meta name="author" content="Ada &amp; Bo"></head><body><meta name="author" content="Not me"></body></html>';
  assert.deepEqual(htmlMeta(page), { lang: 'en_gb', date: '2026-12-02T08:00:00Z', tags: 'sea, tide', author: 'Ada & Bo' });
  assert.deepEqual(importMeta(htmlMeta(page)).meta, { lang: 'en-GB', date: '2026-12-02T08:00:00Z', tags: ['sea', 'tide'], author: 'Ada & Bo' });
  assert.deepEqual(htmlMeta('<html lang="not a tag"><p>x</p>'), {});
  assert.deepEqual(htmlMeta(undefined), {});
});
