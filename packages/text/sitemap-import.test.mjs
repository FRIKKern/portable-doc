// SPDX-License-Identifier: Apache-2.0
// fromSitemap reads a sitemap (sitemap-import.js): the host as the title, a facts table, the pages grouped by path
// as nested headings of link tables with lastmod, changefreq, priority and languages, pages on another host apart
// with a notice, an index as a table of child sitemaps; nothing fetched; { } < > kept as text; and hostile inputs
// cut by the import's one work meter in under 1 s.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { fromSitemap } from './sitemap-import.js';

const URLSET = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <url><loc>https://example.com/</loc><lastmod>2026-03-01</lastmod><changefreq>daily</changefreq><priority>1.0</priority>
    <xhtml:link rel="alternate" hreflang="en" href="https://example.com/"/><xhtml:link rel="alternate" hreflang="de" href="https://example.com/de/"/></url>
  <url><loc>https://example.com/docs/guide/install</loc><lastmod>2025-12-24T10:00:00+00:00</lastmod>
    <image:image><image:loc>https://example.com/i.png</image:loc></image:image></url>
  <url><loc>https://example.com/blog/</loc></url>
  <url><loc>https://example.com/docs/faq?x=1</loc><lastmod>2026-01-15</lastmod></url>
  <url><loc>https://cdn.other.net/page</loc></url>
  <url><loc>javascript:alert(1)</loc></url>
</urlset>
`;
const INDEX = '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://example.com/a.xml</loc><lastmod>2026-01-01</lastmod></sitemap><sitemap><loc>https://example.com/b.xml</loc></sitemap></sitemapindex>';
const PAGES = 'Page | Last modified | Change frequency | Priority | Languages';

// The doc's blocks in short: a heading as `# text`, a table as its rows of cell words, a link as [words](href).
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.value)).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));

test('a urlset imports to a facts table and its pages as an outline by path, with pages on another host apart and a notice', () => {
  const { doc, notices } = fromSitemap(URLSET);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'example.com');
  assert.deepEqual(doc.blocks.map(short), [
    ['Fact | Value', 'Pages | 6', 'On other hosts | 2', 'Images | 1', 'Newest lastmod | 2026-03-01', 'Oldest lastmod | 2025-12-24T10:00:00+00:00'],
    '# /',
    [PAGES, '[/](https://example.com/) | 2026-03-01 | daily | 1.0 | en, de'],
    '# docs/',
    [PAGES, '[/docs/faq?x=1](https://example.com/docs/faq?x=1) | 2026-01-15 |  |  | '],
    '## guide/',
    [PAGES, '[/docs/guide/install](https://example.com/docs/guide/install) | 2025-12-24T10:00:00+00:00 |  |  | '],
    '# blog/',
    [PAGES, '[/blog/](https://example.com/blog/) |  |  |  | '],
    '# Other hosts',
    [PAGES, '[https://cdn.other.net/page](https://cdn.other.net/page) |  |  |  | ', 'javascript:alert(1) |  |  |  | '],
  ]);
  assert.deepEqual(notices, [{ code: 'sitemap_other_host', path: '/blocks/10', host: 'example.com', hosts: ['cdn.other.net', '(none)'], count: 2, fix: 'a sitemap lists pages on its own host (example.com); these are listed apart' }]);
  // The reader reads no file and fetches nothing: it has no way to.
  const source = fs.readFileSync(new URL('./sitemap-import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]node:|\bfetch\(|\brequire\(|import\(|XMLHttpRequest/);
  // Import picks it by its own ending and by --from sitemap; a .xml stays with the rows it went to.
  assert.equal(formatOf('site.sitemap', URLSET)?.id, 'sitemap');
  assert.equal(fileRow('sitemap').read(URLSET).doc.title, 'example.com');
  assert.notEqual(formatOf('sitemap.xml', URLSET)?.id, 'sitemap');
  assert.match(fromSitemap('<rss/>').failure.message, /root element is <rss>/);
});

test('a sitemap index imports to a table of its child sitemaps as links, none fetched', () => {
  const { doc, notices } = fromSitemap(INDEX);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'example.com');
  assert.deepEqual(doc.blocks.map(short), [
    ['Fact | Value', 'Sitemaps | 2', 'Newest lastmod | 2026-01-01', 'Oldest lastmod | 2026-01-01'],
    '# Sitemaps',
    'Each child sitemap is a link; none is fetched.',
    ['Sitemap | Last modified', '[https://example.com/a.xml](https://example.com/a.xml) | 2026-01-01', '[https://example.com/b.xml](https://example.com/b.xml) | '],
  ]);
  assert.deepEqual(notices, []);
});

test('{ } < > in addresses and fields stay text', () => {
  const text = '<urlset><url><loc>https://example.com/{a}/&lt;b&gt;</loc><changefreq>{{ x }} &lt;script&gt;</changefreq></url></urlset>';
  const { doc } = fromSitemap(text);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.slice(1).map(short), ['# {a}/', [PAGES, '[/{a}/<b>](https://example.com/{a}/<b>) |  | {{ x }} <script> |  | ']]);
  const inline = doc.blocks.flatMap((b) => (b.type === 'table' ? [...b.head, ...b.rows].flat(2) : b.content)).flatMap((n) => (n.type === 'link' ? [n, ...n.children] : [n]));
  assert.ok(inline.every((n) => n.type === 'text' || n.type === 'link'));
});

test('200,000 url entries, a 10,000-deep path, a 5 MB loc and a billion-laughs DOCTYPE end under 1 s', () => {
  const CASES = {
    many: `<urlset>${'<url><loc>https://example.com/a</loc></url>'.repeat(200_000)}</urlset>`,
    deep: `<urlset><url><loc>https://example.com/${'a/'.repeat(10_000)}x</loc></url></urlset>`,
    huge: `<urlset><url><loc>https://example.com/${'x'.repeat(5_000_000)}</loc></url></urlset>`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromSitemap(text, { budget: 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this sitemap was not read: the import's work budget ran out.", name);
  }
  // Under the default budget each still ends in time; the many and the huge are cut with the notice.
  for (const name of Object.keys(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromSitemap(CASES[name]));
    assert.ok(validate(doc).ok, name);
    if (name !== 'deep') assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
  }
  // A deep path nests 6 headings at most; the 6th holds the rest of the path.
  const deep = fromSitemap(CASES.deep).doc.blocks.filter((b) => b.type === 'heading');
  assert.deepEqual(deep.map((b) => b.level), [1, 2, 3, 4, 5, 6]);
  assert.equal(words(deep[5].content), `${Array(9_995).fill('a').join('/')}/`);
  // The DOCTYPE is never read: its entities stay as written.
  const laughs = `<!DOCTYPE urlset [<!ENTITY a "lol">${Array.from({ length: 9 }, (_, i) => `<!ENTITY ${'b'.repeat(i + 1)} "${'&a;'.repeat(10)}">`).join('')}]>`;
  const { doc } = underBudget(1000, () => fromSitemap(`${laughs}<urlset><url><loc>https://example.com/</loc><changefreq>&bbbbbbbbb;</changefreq></url></urlset>`));
  assert.deepEqual(short(doc.blocks[2]), [PAGES, '[/](https://example.com/) |  | &bbbbbbbbb; |  | ']);
});
