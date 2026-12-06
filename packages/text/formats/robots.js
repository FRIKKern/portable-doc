// SPDX-License-Identifier: Apache-2.0
// A robots.txt (RFC 9309), read as text: no address is fetched and no sitemap read. Its own ending, .robots (a file named robots.txt through convert --from robots; .txt is shared). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromRobots } from '../robots-import.js';

export const format = {
  order: 486,
  id: 'robots',
  name: 'robots.txt',
  ends: ['robots'],
  // No other format ends in .robots; a file named robots.txt comes by --from robots.
  root: (text, end) => end === 'robots',
  browser: true,
  read: (text, { name, limits } = {}) => fromRobots(text, limits, { title: (typeof name === 'string' && name.replace(/^.*[/\\]/, '')) || undefined }),
  help: `A robots.txt (*.robots, or a file named robots.txt with convert --from robots) imports as a crawler rules
doc titled by its file name, read as text: no address is fetched and no sitemap read. One line says the most
specific (longest) matching rule wins and Allow wins a tie; then a heading per group naming its user agents
(* as "all crawlers"), the # lines above it as its note, a table of each Allow or Disallow rule with its path
pattern as code and what it matches in words ("everything", "nothing", "paths starting /x", "paths ending
.pdf"), and its Crawl-delay. Sitemap lines, wherever they are, are a list of links. A group with no rules, a
rule before any User-agent and each unknown field get a notice.`,
  sample: '# Everyone stays out of the admin.\nUser-agent: *\nDisallow: /admin/\nAllow: /admin/help$\nCrawl-delay: 2\n\nUser-agent: Googlebot\nUser-agent: Bingbot\nDisallow: /*.pdf$\n\nSitemap: https://example.com/sitemap.xml\n',
};
