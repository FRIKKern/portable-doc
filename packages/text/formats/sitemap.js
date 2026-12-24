// SPDX-License-Identifier: Apache-2.0
// A sitemap (sitemaps.org 0.9), read as text: no page or child sitemap is fetched. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromSitemap } from '../sitemap-import.js';
import { hidesKeys } from '../hides-keys.js';

export const format = {
  order: 269,
  id: 'sitemap',
  name: 'Sitemap (sitemaps.org)',
  ends: ['sitemap'],
  // .xml is shared with feeds, Confluence and DocBook, so a sitemap.xml comes in by --from sitemap; its own
  // ending is always a sitemap's: one whose root is not <urlset> or <sitemapindex> fails with its reason.
  root: (text, end) => end === 'sitemap',
  text: true,
  browser: true,
  read: hidesKeys((text, { limits } = {}) => fromSitemap(text, limits)),
  help: `A sitemap (sitemap.xml by --from sitemap, or .sitemap; sitemaps.org 0.9) imports as a site map doc titled by its
host: a facts table of the pages, image, video and news entries and the newest and oldest lastmod; then the pages
of a <urlset> grouped by path, a heading per path segment nested up to 6 levels, each group a table of its pages
as links with lastmod, changefreq, priority and the hreflang alternates as a language list. Pages on another host
are listed apart under Other hosts, with a notice. A <sitemapindex> is a table of its child sitemaps as links and
their lastmod. Passwords, tokens and keys show as (hidden) where a name, an address or their shape tells them.
Nothing is fetched; the DOCTYPE is never read and no entity it declares is expanded.`,
  sample: '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://example.com/</loc><lastmod>2026-01-02</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>\n  <url><loc>https://example.com/docs/install</loc><lastmod>2026-01-01</lastmod></url>\n</urlset>\n',
};
