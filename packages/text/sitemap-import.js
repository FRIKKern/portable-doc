// SPDX-License-Identifier: Apache-2.0
// fromSitemap: a sitemaps.org 0.9 sitemap (urlset) or sitemap index (sitemapindex) as a site map doc, titled by the
// host of its first page. Text only: no page or child sitemap is fetched and nothing past the text is read.
//   facts          pages (or sitemaps), the newest and oldest lastmod, image, video and news entries counted
//   urlset         the pages grouped by their folders into nested headings (the sixth level holds every folder
//                  past it), each group a table: the page as a link, lastmod, changefreq, priority, its hreflang
//                  languages and its media counts (the first images linked); pages on another host apart under
//                  Other hosts, with a notice
//   sitemapindex   a table of the child sitemaps, each a link (never fetched) with its lastmod
// docbook-import.js's xmlTree reads the XML on the import's work meter (import-work.js): a DOCTYPE is never read,
// only the five XML entities are decoded (any other stays as written, one notice). Every entry, heading and row
// draws on the same meter; where it runs out the rest is left out, said in a last paragraph and the budget
// notice. Doc text only ever becomes text nodes (t), so { } < > in it stay text.

import { xmlTree } from './docbook-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { safeImageUrl, safeUrl } from './util.js';

/** The notice for pages on another host than the sitemap's: they are listed apart. */
export const OTHER_HOST = 'sitemap_other_host';
const ROOTS = new Set(['urlset', 'sitemapindex']);
const LEVELS = 6;
const LINKED_IMAGES = 3;
const PAGE_HEAD = ['Page', 'Last modified', 'Change frequency', 'Priority', 'Languages', 'Media'];
const CUT = "The rest of this sitemap was not read: the import's work budget ran out.";
// A full address: its scheme, user info (left out), host and path.
const ADDRESS = /^[a-z][a-z\d+.-]*:\/\/(?:[^@/?#]*@)?([^/?#]*)([^?#]*)/i;
const NONE = { kids: [] };

/** The one way doc text enters the doc: a text node, never markup. */
const t = (value) => (value ? [{ type: 'text', value }] : []);
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const isEl = (n) => typeof n !== 'string';
const textOf = (n) => (typeof n === 'string' ? n : n.kids.map(textOf).join(''));
const kid = (n, name) => n.kids.find((k) => isEl(k) && k.name === name) ?? NONE;
const field = (n, name) => squash(textOf(kid(n, name)));
const plural = (n, one, many = `${one}s`) => `${numberText(n)} ${n === 1 ? one : many}`;
const link = (href, words) => (href ? [{ type: 'link', href, children: t(words) }] : t(words));

/** One <url> or <sitemap> as an entry. */
function entryOf(n) {
  const loc = field(n, 'loc');
  const m = ADDRESS.exec(loc);
  const kids = n.kids.filter(isEl);
  const named = (name) => kids.filter((k) => k.name === name);
  const langs = named('link').filter((k) => /^alternate$/i.test(k.attrs.get('rel') ?? '') && k.attrs.get('hreflang'));
  return { line: n.line, loc, href: safeUrl(loc), host: m ? m[1].toLowerCase() : '', path: m ? m[2] || '/' : loc, lastmod: field(n, 'lastmod'), changefreq: field(n, 'changefreq'), priority: field(n, 'priority'), langs: langs.map((k) => k.attrs.get('hreflang')), images: named('image').map((k) => field(k, 'loc')), videos: named('video').length, news: named('news').length };
}

/** An entry's image, video and news counts as inline nodes, then its first images linked by their file names. */
function media(e) {
  const counts = [[e.images.length, 'image'], [e.videos, 'video'], [e.news, 'news entry', 'news entries']].filter(([n]) => n);
  const out = t(counts.map(([n, one, many]) => plural(n, one, many)).join(', '));
  const images = e.images.map((src) => safeImageUrl(src)).filter(Boolean).slice(0, LINKED_IMAGES);
  images.forEach((href, k) => out.push({ type: 'text', value: k ? ', ' : ': ' }, { type: 'link', href, children: t(href.replace(/[?#].*$/, '').replace(/^.*\//, '') || href) }));
  return out;
}

/**
 * The sitemap text as { doc, notices } by the rules above, or { doc: null, notices: [], failure } when its root
 * element is not urlset or sitemapindex. `limits` are the import's (import-work.js). Never throws.
 */
export function fromSitemap(text, limits) {
  const s = typeof text === 'string' ? text : '';
  const meter = meterFor(limits);
  let file;
  try {
    file = xmlTree(s, meter, ROOTS);
  } catch {
    file = { root: null };
  }
  if (!ROOTS.has(file.root)) {
    const message = file.root ? `not a sitemap: its root element is <${file.root}>, not urlset or sitemapindex` : 'not a sitemap: it has no root element';
    return { doc: null, notices: [], failure: { kind: 'sitemap', message } };
  }
  // What the read kept is bounded by the work it was charged; past a cut read (xmlTree gives back the step it
  // could not pay for, so the meter alone does not say), building it charges nothing more.
  const readOver = meter.over || Boolean(file.cut);
  let short = false;
  let stop = file.cut?.line ?? 0;
  const spend = (n, line) => readOver || meter.spend(n) || ((short = true), (stop ||= line), false);
  const index = file.root === 'sitemapindex';
  const top = file.top.kids.find((k) => isEl(k) && k.name === file.root) ?? NONE;

  const entries = [];
  for (const n of top.kids) {
    if (!isEl(n) || n.name !== (index ? 'sitemap' : 'url')) continue;
    const e = entryOf(n);
    if (!spend(8 * CELL_WORK + e.loc.length, n.line)) break;
    if (e.loc) entries.push(e);
  }
  const host = entries.find((e) => e.host)?.host ?? '';
  const own = entries.filter((e) => e.host === host);
  const other = entries.filter((e) => e.host !== host);

  const blocks = [];
  const notices = [];
  const heading = (level, words, line) => spend(CELL_WORK + words.length, line) && blocks.push({ type: 'heading', level, content: t(words) });
  const table = (head, list, row) => {
    const rows = [];
    for (const e of list) {
      if (short || !spend(head.length * CELL_WORK, e.line)) break;
      rows.push(row(e));
    }
    if (rows.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows });
  };
  const pages = (list, words) => table(PAGE_HEAD, list, (e) => [link(e.href, words(e)), t(e.lastmod), t(e.changefreq), t(e.priority), t(e.langs.join(', ')), media(e)]);

  // Facts: the count, the newest and oldest lastmod, and the extensions counted.
  let newest = null;
  let oldest = null;
  for (const e of entries) {
    const ms = e.lastmod.length <= 64 ? Date.parse(e.lastmod) : NaN;
    if (Number.isNaN(ms)) continue;
    if (!newest || ms > newest.ms) newest = { ms, e };
    if (!oldest || ms < oldest.ms) oldest = { ms, e };
  }
  const count = (key) => entries.reduce((sum, e) => sum + (Array.isArray(e[key]) ? e[key].length : e[key]), 0);
  const facts = [
    [index ? 'Sitemaps' : 'Pages', numberText(entries.length)],
    ...(newest ? [['Newest change', newest.e.lastmod], ['Oldest change', oldest.e.lastmod]] : []),
    ...[['images', 'Images'], ['videos', 'Videos'], ['news', 'News entries']].map(([key, name]) => [name, count(key)]).filter(([, n]) => n).map(([name, n]) => [name, numberText(n)]),
    ...(other.length && !index ? [['Pages on other hosts', numberText(other.length)]] : []),
  ];
  table(['Fact', 'Value'], facts, ([name, value]) => [t(name), t(value)]);

  if (index) {
    if (entries.length && heading(1, 'Sitemaps', entries[0].line)) {
      blocks.push({ type: 'paragraph', content: t('Each child sitemap is linked here and never fetched.') });
      table(['Sitemap', 'Last modified'], entries, (e) => [link(e.href, e.loc), t(e.lastmod)]);
    }
  } else {
    // The pages by their folders: one node per folder, the sixth level holding every folder past it.
    const root = { text: '/', kids: new Map(), pages: [] };
    for (const e of own) {
      if (!spend(LEVELS * CELL_WORK, e.line)) break;
      const folders = e.path.slice(0, e.path.lastIndexOf('/') + 1).split('/').filter(Boolean);
      const keys = folders.length > LEVELS ? [...folders.slice(0, LEVELS - 1), folders.slice(LEVELS - 1).join('/')] : folders;
      let node = root;
      for (const key of keys) {
        let next = node.kids.get(key);
        if (!next) node.kids.set(key, (next = { text: `${node.text}${key}/`, kids: new Map(), pages: [] }));
        node = next;
      }
      node.pages.push(e);
    }
    // Written in order, depth first; the root's pages under "/".
    for (const stack = [[root, 0]]; stack.length && !short; ) {
      const [node, depth] = stack.pop();
      if ((depth || node.pages.length) && heading(Math.max(1, depth), node.text, node.pages[0]?.line ?? 1)) pages(node.pages, (e) => e.path);
      const kids = [...node.kids.values()];
      for (let k = kids.length - 1; k >= 0; k--) stack.push([kids[k], depth + 1]);
    }
    if (other.length && !short && heading(1, 'Other hosts', other[0].line)) {
      const words = `${plural(other.length, 'page')} in this sitemap ${other.length === 1 ? 'is' : 'are'} not on ${host}, so ${other.length === 1 ? 'it is' : 'they are'} listed apart.`;
      blocks.push({ type: 'paragraph', content: t(words) });
      notices.push({ code: OTHER_HOST, importer: 'sitemap', path: `/blocks/${blocks.length - 1}`, line: other[0].line, fix: words });
      pages(other, (e) => e.loc);
    }
  }

  if (file.doctype) notices.push({ code: 'sitemap_doctype_ignored', path: '/blocks', line: file.doctype, fix: 'the DOCTYPE is never read: no entity it declares is expanded and nothing it names is fetched' });
  if (file.entities) notices.push({ code: 'sitemap_entity_kept', path: '/blocks', line: file.entities, fix: 'an entity other than the five XML ones is kept as written, never expanded' });
  if (readOver || short) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    const lines = (s.match(/\n/g)?.length ?? 0) + 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, stop || 1, lines - (stop || 1) + 1));
  }
  return { doc: importMeta({ title: host || 'Sitemap', blocks }), notices };
}
