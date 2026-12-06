// SPDX-License-Identifier: Apache-2.0
// A sitemaps.org sitemap or sitemap index, read as text: no page or child sitemap is fetched. Its own ending, .sitemap (a sitemap.xml through convert --from sitemap; .xml stays with the formats that read it already). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromSitemap } from '../sitemap-import.js';

export const format = {
  order: 266,
  id: 'sitemap',
  name: 'Sitemap',
  ends: ['sitemap'],
  browser: true,
  read: (text, { limits } = {}) => fromSitemap(text, limits),
  help: `A sitemaps.org sitemap (.sitemap, or a sitemap.xml with convert --from sitemap) imports as a site map doc
titled by its host, read as text: no page or child sitemap is fetched. A facts table (pages, the newest and
oldest lastmod, image, video and news entries), then the pages grouped by their folders into nested headings
(six levels at most), each group a table of its pages as links with lastmod, changefreq, priority, hreflang
languages and media counts. A sitemap index is a table of its child sitemaps as links with their lastmod. Pages
on another host are listed apart under Other hosts, with a notice. A DOCTYPE is never read and only the five XML
entities are decoded.`,
  sample: '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>https://example.com/docs/start</loc>\n    <lastmod>2024-05-01</lastmod>\n  </url>\n</urlset>\n',
};
