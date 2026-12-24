// SPDX-License-Identifier: Apache-2.0
// fromSitemap: a sitemap (sitemaps.org 0.9) as a site map doc. Text only: no page and no child sitemap is
// fetched, and no file is read. docbook-import.js's xmlTree reads the XML: the DOCTYPE is never read and
// only the five XML entities are decoded. Written, under the host of the first <loc>:
//   a facts table     pages (or child sitemaps), image, video and news entries counted, newest and oldest lastmod
//   a <urlset>        its pages grouped by path: a heading per path segment, nested (the 6th level holds the rest
//                     of a deeper path), and under each a table of its pages: a link, lastmod, changefreq,
//                     priority and the hreflang alternates as a language list
//   # Other hosts     pages on another host, listed apart, one sitemap_other_host notice
//   a <sitemapindex>  a table of its child sitemaps, links never fetched, and their lastmod
// Each address passes safeUrl; one it refuses (javascript:) stays text. The parse and every page are drawn
// from the import's work meter (import-work.js); where it runs out the rest is left out, said in a last
// paragraph and the notice. Nodes are built as text, never read as Markdown, so { } < > stay text.

import { rootSaid, xmlTree } from './docbook-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { hideText } from './masked-doc.js';
import { numberText } from './number-text.js';
import { safeUrl } from './util.js';

const CUT = "The rest of this sitemap was not read: the import's work budget ran out.";
const ROOTS = new Set(['urlset', 'sitemapindex']);
const DEPTH = 6;
const HOST = /^[a-z][\w+.-]*:\/\/(?:[^/?#]*@)?([^/?#:]*)/i;
const PAGE_HEAD = ['Page', 'Last modified', 'Change frequency', 'Priority', 'Languages'];

const t = (value) => (value ? [{ type: 'text', value }] : []);
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const textOf = (n) => (typeof n === 'string' ? n : n.kids.map(textOf).join(''));
const els = (n) => n.kids.filter((k) => typeof k !== 'string');
const field = (n, name) => squash(textOf(els(n).find((k) => k.name === name) ?? ''));
const hostOf = (loc) => HOST.exec(loc)?.[1].toLowerCase() ?? '';
const link = (loc, words) => (safeUrl(loc) ? [{ type: 'link', href: safeUrl(loc), children: t(words) }] : t(words || loc));
const heading = (level, words) => ({ type: 'heading', level, content: t(words) });

/**
 * A sitemap's text as { doc, notices } by the rules above, or { doc: null, notices: [], failure } when its
 * root element is not <urlset> or <sitemapindex>. `limits` is the import's limits or its meter. Never
 * throws, reads no file and fetches nothing.
 */
export function fromSitemap(text, limits) {
  const meter = meterFor(limits);
  let file;
  try {
    file = xmlTree(typeof text === 'string' ? text : '', meter, ROOTS);
  } catch {
    file = { root: null };
  }
  if (!ROOTS.has(file.root)) {
    const message = file.root ? `not a sitemap: its root element is ${rootSaid(file.root)}, not <urlset> or <sitemapindex>` : 'not a sitemap: it has no <urlset> or <sitemapindex> element';
    return { doc: null, notices: [], failure: { kind: 'sitemap', message } };
  }
  const index = file.root === 'sitemapindex';
  const entries = [];
  const counts = { image: 0, video: 0, news: 0 };
  let cutLine = 0;
  // Each entry is charged its cells and its bytes on the same meter as the parse, before its path is
  // split; the first one past the budget ends the doc there.
  for (const n of els(els(file.top)[0])) {
    if (n.name !== (index ? 'sitemap' : 'url')) continue;
    const loc = hideText(field(n, 'loc'));
    const langs = els(n).filter((k) => k.name === 'link' && /alternate/i.test(k.attrs.get('rel') ?? '') && k.attrs.get('hreflang')).map((k) => k.attrs.get('hreflang'));
    if (!meter.spend(PAGE_HEAD.length * CELL_WORK + loc.length + langs.join().length)) {
      cutLine = n.line;
      break;
    }
    for (const k of els(n)) if (k.name in counts) counts[k.name]++;
    entries.push({ loc, host: hostOf(loc), lastmod: field(n, 'lastmod'), changefreq: field(n, 'changefreq'), priority: field(n, 'priority'), langs });
  }

  const host = entries[0]?.host ?? '';
  // A child sitemap on another host is still one of the index's; only pages are listed apart.
  const ours = entries.filter((e) => index || e.host === host);
  const others = entries.filter((e) => !index && e.host !== host);
  const dated = entries.map((e) => ({ ...e, at: Date.parse(e.lastmod) })).filter((e) => !Number.isNaN(e.at)).sort((a, b) => a.at - b.at);
  const facts = [[index ? 'Sitemaps' : 'Pages', numberText(entries.length)]];
  if (others.length) facts.push(['On other hosts', numberText(others.length)]);
  for (const [kind, word] of [['image', 'Images'], ['video', 'Videos'], ['news', 'News entries']]) if (counts[kind]) facts.push([word, numberText(counts[kind])]);
  if (dated.length) facts.push(['Newest lastmod', dated.at(-1).lastmod], ['Oldest lastmod', dated[0].lastmod]);
  const blocks = [{ type: 'table', head: [t('Fact'), t('Value')], rows: facts.map((row) => row.map(t)) }];
  const row = (e, words) => [link(e.loc, words), t(e.lastmod), t(e.changefreq), t(e.priority), t(e.langs.join(', '))];
  const table = (head, rows) => rows.length && blocks.push({ type: 'table', head: head.map(t), rows });

  if (index) {
    blocks.push(heading(1, 'Sitemaps'), { type: 'paragraph', content: t('Each child sitemap is a link; none is fetched.') });
    table(['Sitemap', 'Last modified'], entries.map((e) => [link(e.loc, e.loc), t(e.lastmod)]));
  } else {
    // The pages as a tree of path segments: a page sits at the segments before its last one.
    const tree = { kids: new Map(), rows: [] };
    for (const e of ours) {
      const path = (e.loc.replace(HOST, '').split(/[?#]/)[0] || '/').replace(/^\/?/, '/');
      const segs = path.split('/').slice(1, -1);
      const groups = segs.length > DEPTH ? [...segs.slice(0, DEPTH - 1), segs.slice(DEPTH - 1).join('/')] : segs;
      let node = tree;
      for (const seg of groups) {
        if (!node.kids.has(seg)) node.kids.set(seg, { kids: new Map(), rows: [] });
        node = node.kids.get(seg);
      }
      node.rows.push(row(e, e.loc.replace(HOST, '') || '/'));
    }
    if (tree.rows.length) blocks.push(heading(1, '/'));
    const walk = (node, level) => {
      table(PAGE_HEAD, node.rows);
      for (const [seg, kid] of node.kids) {
        blocks.push(heading(level, `${seg}/`));
        walk(kid, level + 1);
      }
    };
    walk(tree, 1);
  }
  const notices = [];
  if (others.length) {
    blocks.push(heading(1, 'Other hosts'));
    table(PAGE_HEAD, others.map((e) => row(e, e.loc)));
    const hosts = [...new Set(others.map((e) => e.host || '(none)'))];
    notices.push({ code: 'sitemap_other_host', path: `/blocks/${blocks.length - 1}`, host, hosts, count: others.length, fix: `a sitemap lists pages on its own host (${host || 'none'}); these are listed apart` });
  }
  cutLine ||= file.cut?.line ?? 0;
  if (cutLine) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, cutLine, 1));
  }
  return { doc: importMeta({ title: host || 'Sitemap', blocks }), notices };
}
