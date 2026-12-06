// SPDX-License-Identifier: Apache-2.0
// fromSitemap reads a sitemaps.org sitemap or sitemap index (sitemap-import.js): the host as the title, a facts
// table, the pages grouped by folder into nested headings with their lastmod, changefreq, priority, languages and
// media, pages on another host apart with a notice, an index as a table of child sitemaps; nothing fetched, { } < >
// kept as text, and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { OTHER_HOST, fromSitemap } from './sitemap-import.js';

const NS = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:xhtml="http://www.w3.org/1999/xhtml"';
const URLSET = `<?xml version="1.0" encoding="UTF-8"?>
<urlset ${NS}>
  <url><loc>https://example.com/</loc><lastmod>2024-01-10</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>
  <url>
    <loc>https://example.com/docs/guide/setup/install</loc><lastmod>2024-03-05T10:00:00+00:00</lastmod><changefreq>monthly</changefreq><priority>0.8</priority>
    <xhtml:link rel="alternate" hreflang="de" href="https://example.com/de/docs/guide/setup/install"/>
    <xhtml:link rel="alternate" hreflang="en" href="https://example.com/docs/guide/setup/install"/>
    <image:image><image:loc>https://example.com/img/install.png</image:loc></image:image>
  </url>
  <url><loc>https://example.com/docs/intro</loc><lastmod>2023-12-01</lastmod></url>
  <url><loc>https://cdn.example.org/files/a.pdf</loc></url>
</urlset>
`;
const INDEX = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://example.com/sitemap-docs.xml</loc><lastmod>2024-02-01</lastmod></sitemap>
  <sitemap><loc>https://example.com/sitemap-blog.xml.gz</loc></sitemap>
</sitemapindex>
`;

// The doc's blocks in short: a heading as `#.. text`, a table as its rows of cell words with links as [words](href).
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.value)).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const HEAD = 'Page | Last modified | Change frequency | Priority | Languages | Media';
const CUT = "The rest of this sitemap was not read: the import's work budget ran out.";
// Imports with fetch made to fail, so a read that fetched anything fails the test.
function offline(read) {
  const [was, calls] = [globalThis.fetch, []];
  globalThis.fetch = (...args) => calls.push(args) && Promise.reject(new Error('fetched'));
  try {
    return { ...read(), fetched: calls.length };
  } finally {
    globalThis.fetch = was;
  }
}

test('a urlset imports to the host title, facts, pages nested by folder, languages and images, and another host apart with a notice; nothing is fetched', () => {
  const { doc, notices, fetched } = offline(() => fromSitemap(URLSET));
  assert.equal(fetched, 0);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'example.com');
  assert.deepEqual(doc.blocks.map(short), [
    ['Fact | Value', 'Pages | 4', 'Newest change | 2024-03-05T10:00:00+00:00', 'Oldest change | 2023-12-01', 'Images | 1', 'Pages on other hosts | 1'],
    '# /',
    [HEAD, '[/](https://example.com/) | 2024-01-10 | daily | 1.0 |  | '],
    '# /docs/',
    [HEAD, '[/docs/intro](https://example.com/docs/intro) | 2023-12-01 |  |  |  | '],
    '## /docs/guide/',
    '### /docs/guide/setup/',
    [HEAD, '[/docs/guide/setup/install](https://example.com/docs/guide/setup/install) | 2024-03-05T10:00:00+00:00 | monthly | 0.8 | de, en | 1 image: [install.png](https://example.com/img/install.png)'],
    '# Other hosts',
    '1 page in this sitemap is not on example.com, so it is listed apart.',
    [HEAD, '[https://cdn.example.org/files/a.pdf](https://cdn.example.org/files/a.pdf) |  |  |  |  | '],
  ]);
  const line = URLSET.split('\n').findIndex((l) => l.includes('cdn.example.org')) + 1;
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.line, n.path]), [[OTHER_HOST, 'sitemap', line, '/blocks/9']]);
  assert.equal(fileRow('sitemap')?.read(URLSET).doc.title, 'example.com');
  assert.equal(formatOf('site.sitemap', URLSET)?.id, 'sitemap');
});

test('a sitemap index imports to a table of its child sitemaps as links, none fetched', () => {
  const { doc, notices, fetched } = offline(() => fromSitemap(INDEX));
  assert.equal(fetched, 0);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'example.com');
  assert.deepEqual(doc.blocks.map(short), [
    ['Fact | Value', 'Sitemaps | 2', 'Newest change | 2024-02-01', 'Oldest change | 2024-02-01'],
    '# Sitemaps',
    'Each child sitemap is linked here and never fetched.',
    ['Sitemap | Last modified', '[https://example.com/sitemap-docs.xml](https://example.com/sitemap-docs.xml) | 2024-02-01', '[https://example.com/sitemap-blog.xml.gz](https://example.com/sitemap-blog.xml.gz) | '],
  ]);
  assert.deepEqual(notices, []);
  assert.equal(fromSitemap('<html><body/></html>').failure?.kind, 'sitemap');
  assert.equal(fromSitemap('').failure?.kind, 'sitemap');
});

test('{ } < > in the text stay text, and an unsafe page or image address is no link', () => {
  const text = `<urlset ${NS}><url><loc>https://example.com/a{b}&lt;c&gt;</loc><changefreq>&lt;b&gt;{x}&lt;/b&gt;</changefreq><priority>{{ p }}</priority><image:image><image:loc>javascript:alert(1)</image:loc></image:image></url><url><loc>javascript:alert(2)</loc></url></urlset>`;
  const { doc } = fromSitemap(text);
  assert.ok(validate(doc).ok);
  const rows = doc.blocks.filter((b) => b.type === 'table').slice(1).map((b) => b.rows.map((r) => r.map(words).join(' | ')));
  assert.deepEqual(rows, [['[/a{b}<c>](https://example.com/a{b}<c>) |  | <b>{x}</b> | {{ p }} |  | 1 image'], ['javascript:alert(2) |  |  |  |  | ']]);
  const inline = doc.blocks.flatMap((b) => (b.type === 'table' ? b.rows.flat(2) : b.content));
  assert.ok(inline.every((n) => n.type === 'text' || (n.type === 'link' && n.href.startsWith('https://') && n.children.every((c) => c.type === 'text'))));
});

test('200,000 url entries, a 10,000-deep path, a 5 MB loc and a billion-laughs DOCTYPE end under 1 s, cut with the budget notice', () => {
  const many = `<urlset ${NS}>\n${Array.from({ length: 200_000 }, (_, i) => `<url><loc>https://example.com/p${i}</loc></url>\n`).join('')}</urlset>\n`;
  const huge = `<urlset ${NS}><url><loc>https://example.com/${'x'.repeat(5_000_000)}</loc></url></urlset>`;
  for (const [name, text] of Object.entries({ many, huge })) {
    const { doc, notices } = underBudget(1000, () => fromSitemap(text, { budget: 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), CUT, name);
    // Under the default budget they still end in time.
    assert.ok(validate(underBudget(1000, () => fromSitemap(text)).doc).ok, name);
  }
  // What was read before the cut is kept.
  assert.ok(fromSitemap(many, { budget: 100_000 }).doc.blocks[1].type === 'heading');

  const deep = underBudget(1000, () => fromSitemap(`<urlset ${NS}><url><loc>https://example.com/${'a/'.repeat(10_000)}page</loc></url></urlset>`));
  assert.ok(validate(deep.doc).ok);
  assert.deepEqual(deep.doc.blocks.filter((b) => b.type === 'heading').map((b) => b.level), [1, 2, 3, 4, 5, 6]);

  const lol = Array.from({ length: 9 }, (_, k) => `<!ENTITY lol${k + 1} "${`&lol${k};`.repeat(10)}">`).join('');
  const laughs = `<?xml version="1.0"?>\n<!DOCTYPE lolz [<!ENTITY lol0 "lol">${lol}]>\n<urlset ${NS}><url><loc>https://example.com/&lol9;</loc></url></urlset>`;
  const { doc, notices } = underBudget(1000, () => fromSitemap(laughs));
  assert.ok(validate(doc).ok);
  assert.ok(JSON.stringify(doc).length < 2000);
  assert.deepEqual(short(doc.blocks[2]), [HEAD, '[/&lol9;](https://example.com/&lol9;) |  |  |  |  | ']);
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [['sitemap_doctype_ignored', 2], ['sitemap_entity_kept', 3]]);
});
