// SPDX-License-Identifier: Apache-2.0
// One mapping for what every importer reads about a source: the doc's title and meta.lang,
// meta.author, meta.date, meta.tags and meta.source, whatever the format calls them.
//
//   title                    a string, kept as written
//   lang, language           meta.lang, a BCP 47 tag (nb, en-GB); a language's name (Norwegian, norsk) as its tag
//   author, authors, creator meta.author, a string, or a list when there are two or more
//   date                     meta.date, ISO 8601 (2026-12-02) when it reads as a date, else as written
//   tags, keywords           meta.tags, a list; "a, b" as [a, b]
//   source                   meta.source, where the doc came from
//
// Any other key stays under meta as the source gave it.

const TAG = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{1,8})*$/;
// A language's name, in English or its own words or as babel names it, to its tag.
const NAMES = {
  american: 'en-US', british: 'en-GB', bokmal: 'nb', 'bokmål': 'nb', chinese: 'zh', danish: 'da', dansk: 'da',
  deutsch: 'de', dutch: 'nl', english: 'en', espanol: 'es', 'español': 'es', finnish: 'fi', francais: 'fr',
  'français': 'fr', french: 'fr', german: 'de', italian: 'it', japanese: 'ja', ngerman: 'de', nederlands: 'nl',
  norsk: 'nb', norwegian: 'nb', nynorsk: 'nn', polish: 'pl', portuguese: 'pt', spanish: 'es', suomi: 'fi',
  svenska: 'sv', swedish: 'sv', ukenglish: 'en-GB', usenglish: 'en-US',
};
const ALIASES = { language: 'lang', authors: 'author', creator: 'author', keywords: 'tags' };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const WEEKDAY = /^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i;
const pad = (n) => String(n).padStart(2, '0');

/** A language tag or name as a BCP 47 tag: en_us as en-US, Norwegian as nb; anything else as written. */
export function langTag(value) {
  if (typeof value !== 'string') return value;
  const said = value.trim();
  if (Object.hasOwn(NAMES, said.toLowerCase())) return NAMES[said.toLowerCase()];
  if (!TAG.test(said)) return said;
  return said.split(/[-_]/).map((part, i) => (i === 0 ? part.toLowerCase() : part.length === 2 ? part.toUpperCase() : part.length === 4 ? part[0].toUpperCase() + part.slice(1).toLowerCase() : part.toLowerCase())).join('-');
}

const day = (y, m, d) => {
  const at = new Date(Date.UTC(+y, +m - 1, +d));
  return at.getUTCFullYear() === +y && at.getUTCMonth() === +m - 1 && at.getUTCDate() === +d ? `${y}-${pad(m)}-${pad(d)}` : undefined;
};

/** A date as ISO 8601 when it reads as one (2 December 2026, Dec 2, 2026, 2026/12/02, 02.12.2026, <2026-12-02 Wed>); else as written. */
export function isoDate(value) {
  if (typeof value !== 'string') return value;
  const said = value.trim();
  if (/^\d{4}(?:-\d{2}(?:-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?)?)?$/.test(said)) return said;
  const org = /^[<[](\d{4})-(\d{2})-(\d{2})(?:\s+[A-Za-z]{2,3}\.?)?(?:\s+(\d{1,2}:\d{2}))?[>\]]$/.exec(said);
  const on = org && day(org[1], org[2], org[3]);
  if (on) return org[4] ? `${on}T${org[4].padStart(5, '0')}` : on;
  const s = said.replace(WEEKDAY, '');
  let m = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(s);
  if (m) return day(m[1], m[2], m[3]) ?? said;
  if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s))) return day(m[3], m[2], m[1]) ?? said;
  if ((m = new RegExp(`^(\\d{1,2})\\.?\\s+${MONTH},?\\s+(\\d{4})$`, 'i').exec(s))) return day(m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1]) ?? said;
  if ((m = new RegExp(`^${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})$`, 'i').exec(s))) return day(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2]) ?? said;
  return said;
}

// Authors as a string, or a list of two or more; a { name } (Jupyter's authors) as its name.
const authorOf = (value) => {
  if (!Array.isArray(value)) return typeof value === 'string' ? value.trim() || undefined : value;
  const list = value.map((a) => (a && typeof a === 'object' && typeof a.name === 'string' ? a.name : a)).filter((a) => typeof a === 'string' && a.trim()).map((a) => a.trim());
  return list.length === 1 ? list[0] : list.length ? list : undefined;
};
const tagsOf = (value) => (typeof value === 'string' ? value.split(',').map((t) => t.trim()).filter(Boolean) : value);
const VALUE = { lang: langTag, author: authorOf, date: isoDate, tags: tagsOf, source: (v) => (typeof v === 'string' ? v.trim() : v) };

/**
 * A source's fields, keyed as the source keys them, as the doc's { title?, meta? }: title as is,
 * lang, author, date, tags and source under meta in their one form, the rest under meta as given.
 * Keys keep their order; an alias (language, authors) whose own key is already given stays as it is.
 */
export function importMeta(fields) {
  const out = {};
  const meta = {};
  for (const [key, given] of Object.entries(fields ?? {})) {
    if (given === undefined || given === null || given === '') continue;
    if (key === 'title') {
      out.title = given;
      continue;
    }
    const name = Object.hasOwn(ALIASES, key) && !Object.hasOwn(fields, ALIASES[key]) ? ALIASES[key] : key;
    const value = Object.hasOwn(VALUE, name) ? VALUE[name](given) : given;
    if (value !== undefined && !(Array.isArray(value) && !value.length)) meta[name] = value;
  }
  return Object.keys(meta).length ? { ...out, meta } : out;
}

const ENTITIES = { amp: '&', quot: '"', '#39': "'", apos: "'", lt: '<', gt: '>' };
const attrOf = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3]).replace(/&(amp|quot|#39|apos|lt|gt);/g, (_, e) => ENTITIES[e]).trim() : undefined;
};
const HEAD_META = { author: 'author', 'dc.creator': 'author', 'dcterms.creator': 'author', date: 'date', 'dc.date': 'date', 'dcterms.date': 'date', 'article:published_time': 'date', keywords: 'tags' };

/** An HTML page's own facts, before its body: { lang?, author?, date?, tags? } from <html lang> and <meta name|property content>. */
export function htmlMeta(html) {
  const s = typeof html === 'string' ? html.slice(0, Math.max(0, html.search(/<body[\s>]/i)) || 65536) : '';
  const out = {};
  const root = /<html(?=[\s/>])[^>]{0,2048}/i.exec(s);
  const lang = root && attrOf(root[0], 'lang');
  if (lang && TAG.test(langTag(lang))) out.lang = lang;
  for (const m of s.matchAll(/<meta\s[^>]{0,2048}/gi)) {
    const key = HEAD_META[(attrOf(m[0], 'name') ?? attrOf(m[0], 'property') ?? '').toLowerCase()];
    const content = attrOf(m[0], 'content');
    if (key && content && out[key] === undefined) out[key] = content;
  }
  return out;
}
