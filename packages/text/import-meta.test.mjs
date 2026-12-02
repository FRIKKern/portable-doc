// SPDX-License-Identifier: Apache-2.0
// Every importer in this package gives the same facts the same fields (import-meta.js): one sample
// per format states title Guide, language Norwegian, author Ada and date 2 December 2026, each the
// way its format writes them, and each comes out as title Guide, meta.lang nb, meta.author Ada and
// meta.date 2026-12-02. packages/cli/import-meta.test.mjs holds the command line's importers to it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isoDate, langTag } from './import-meta.js';
import { fromAsciiDoc, fromLatex, fromOrg, htmlFacts, importFields, readHtml, readMarkdown, readMdx } from './index.js';

const GUIDE = { title: 'Guide', meta: { lang: 'nb', author: 'Ada', date: '2026-12-02' } };
const facts = (doc) => ({ title: doc.title, meta: { lang: doc.meta?.lang, author: doc.meta?.author, date: doc.meta?.date } });

const SAMPLES = {
  markdown: () => ({ ...importFields(readMarkdown('---\ntitle: Guide\nlang: Norwegian\nauthor: Ada\ndate: 2 December 2026\n---\nText.\n').front.keys) }),
  mdx: () => ({ ...importFields(readMdx("---\ntitle: Guide\nlanguage: norsk\nauthors: [Ada]\ndate: December 2, 2026\n---\nimport X from './x'\n\nText.\n").front.keys) }),
  html: () => {
    const page = '<!doctype html><html lang="NB"><head><title>Guide</title><meta name="author" content="Ada"><meta name="date" content="2 Dec 2026"></head><body><p>Text.</p></body></html>';
    return importFields({ title: readHtml(page).title, ...htmlFacts(page) });
  },
  org: () => fromOrg('#+TITLE: Guide\n#+AUTHOR: Ada\n#+DATE: <2026-12-02 Wed>\n#+LANGUAGE: nb\n\nText.\n').doc,
  latex: () => fromLatex('\\documentclass{article}\n\\usepackage[norsk]{babel}\n\\title{Guide}\n\\author{Ada}\n\\date{2 December 2026}\n\\begin{document}\n\\maketitle\nText.\n\\end{document}\n').doc,
  asciidoc: () => fromAsciiDoc('= Guide\nAda\n:lang: norwegian\n:revdate: 2026/12/02\n\nText.\n').doc,
};

for (const [format, read] of Object.entries(SAMPLES)) {
  test(`${format}: title Guide, language Norwegian, author Ada and 2 December 2026 give title, meta.lang nb, meta.author and meta.date 2026-12-02`, () => {
    assert.deepEqual(facts(read()), GUIDE);
  });
}

test('a language reads as its BCP 47 tag; one not known stays as written', () => {
  assert.deepEqual(['Norwegian', 'norsk', 'Bokmål', 'nynorsk', 'nb', 'NB', 'nb_no', 'en-us', 'zh-hant-tw', 'Klingon', ' de '].map(langTag), ['nb', 'nb', 'nb', 'nn', 'nb', 'nb', 'nb-NO', 'en-US', 'zh-Hant-TW', 'Klingon', 'de']);
});

test('a date reads as ISO 8601 when it is one; else it stays as written', () => {
  const read = ['2 December 2026', 'December 2, 2026', 'Dec 2nd 2026', 'Wed, 2 Dec 2026', '2026/12/02', '<2026-12-02 Wed>', '[2026-12-02 Wed 9:05]', 'December 2026', '2026-12-02T10:00:00Z', '2026', '31 February 2026', 'soon'].map(isoDate);
  assert.deepEqual(read, ['2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02', '2026-12-02T09:05', '2026-12', '2026-12-02T10:00:00Z', '2026', '31 February 2026', 'soon']);
});

test('importFields: authors and tags as lists, other names read as the doc fields, any other key kept, blanks left out', () => {
  assert.deepEqual(importFields({ title: ' Guide ', authors: [{ name: 'Ada' }, 'Bo'], keywords: 'a, b,', draft: true, date: '' }), { title: 'Guide', meta: { author: ['Ada', 'Bo'], tags: ['a', 'b'], draft: true } });
  // A source's own key wins over another name for it; the other stays under its own name.
  assert.deepEqual(importFields({ language: 'English', lang: 'nb', creator: 'Ada', author: 'Bo' }), { meta: { language: 'English', lang: 'nb', creator: 'Ada', author: 'Bo' } });
  assert.deepEqual(importFields({ source: ' https://example.com/a ', title: '' }), { meta: { source: 'https://example.com/a' } });
  assert.deepEqual(importFields(undefined), {});
  assert.deepEqual(importFields(JSON.parse('{"__proto__":"kept"}')), { meta: { ['__proto__']: 'kept' } });
});

test("htmlFacts reads the head only: <html lang>, else a content-language <meta>, and keywords as tags", () => {
  assert.deepEqual(htmlFacts('<html><head><meta http-equiv="content-language" content="nb"><meta name="keywords" content="a, b"><meta property="article:tag" content="c"></head><body><meta name="author" content="Body"></body></html>'), { lang: 'nb', tags: ['a', 'b', 'c'] });
  assert.deepEqual(htmlFacts('<p>No head.</p>'), {});
  assert.deepEqual(htmlFacts(undefined), {});
});
