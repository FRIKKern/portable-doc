// SPDX-License-Identifier: Apache-2.0
// One mapping for what every importer knows of its source, whatever the format calls it:
//   title       the doc's title, trimmed
//   meta.lang   a BCP 47 tag: "Norwegian", "norsk" or babel's "norsk" as nb, en_us as en-US
//   meta.author a string, or a list when the source names more than one
//   meta.date   ISO 8601 when it reads as a date (2 December 2026, December 2, 2026, 02.12.2026,
//               <2026-12-02 Wed>), else kept as written
//   meta.tags   a list; "a, b" as [a, b]
//   meta.source where it came from
// language, locale and dc:language name lang; authors and creator name author; keywords and tag
// name tags; revdate names date, unless the source has that key too. Any other key stays as it was.

const NAMES = {
  en: ['english'],
  'en-GB': ['british', 'ukenglish'],
  'en-US': ['american', 'usenglish'],
  nb: ['norwegian', 'norsk', 'bokmål', 'bokmal', 'norwegian bokmål', 'norwegian bokmal', 'norsk bokmål'],
  nn: ['nynorsk', 'norwegian nynorsk', 'norsk nynorsk'],
  da: ['danish', 'dansk'],
  sv: ['swedish', 'svenska'],
  fi: ['finnish', 'suomi'],
  is: ['icelandic', 'íslenska'],
  de: ['german', 'ngerman', 'deutsch'],
  fr: ['french', 'francais', 'français'],
  es: ['spanish', 'español', 'espanol'],
  it: ['italian', 'italiano'],
  pt: ['portuguese', 'português', 'portugues'],
  nl: ['dutch', 'nederlands'],
  pl: ['polish', 'polski'],
  ru: ['russian'],
  ja: ['japanese'],
  zh: ['chinese'],
};
const LANGS = new Map(Object.entries(NAMES).flatMap(([tag, names]) => names.map((n) => [n, tag])));
const MONTHS = new Map(
  [
    ['january', 'januar'], ['february', 'februar'], ['march', 'mars'], ['april'], ['may', 'mai'], ['june', 'juni'],
    ['july', 'juli'], ['august'], ['september', 'sept'], ['october', 'oktober'], ['november'], ['december', 'desember'],
  ].flatMap((names, i) => [...names, names[0].slice(0, 3), ...names.slice(1).map((n) => n.slice(0, 3))].map((n) => [n, i + 1])),
);
const ALIASES = { language: 'lang', locale: 'lang', 'dc:language': 'lang', authors: 'author', creator: 'author', keywords: 'tags', tag: 'tags', revdate: 'date' };

const isText = (v) => typeof v === 'string' && v.trim() !== '';
const pad = (n) => `${n}`.padStart(2, '0');

/** A language name or tag as a BCP 47 tag (Norwegian as nb, en_us as en-US); anything else as written. */
export function langTag(value) {
  const said = `${value}`.trim();
  const named = LANGS.get(said.toLowerCase());
  if (named) return named;
  if (!/^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})*$/i.test(said)) return said;
  return said
    .split(/[-_]/)
    .map((part, i) => (i === 0 ? part.toLowerCase() : /^[a-z]{2}$|^\d{3}$/i.test(part) ? part.toUpperCase() : /^[a-z]{4}$/i.test(part) ? part[0].toUpperCase() + part.slice(1).toLowerCase() : part.toLowerCase()))
    .join('-');
}

// Year, month and day as YYYY-MM-DD when they name a real day, else undefined. The year is set on its own,
// as Date.UTC reads a year 0 to 99 as 1900 to 1999, and written in four digits, as ISO 8601 asks: 0999, not 999.
function ymd(y, m, d) {
  const [year, month, day] = [Number(y), Number(m), Number(d)];
  const at = new Date(0);
  at.setUTCFullYear(year, month - 1, day);
  return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day ? `${`${year}`.padStart(4, '0')}-${pad(month)}-${pad(day)}` : undefined;
}

/** A date as ISO 8601 when it reads as one, else as written. An ISO date or date-time is kept as it is. */
export function isoDate(value) {
  const said = `${value}`.trim();
  if (/^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(said)) return said;
  const org = /^[<\[](\d{4})-(\d{2})-(\d{2})(?: \p{L}+\.?)?(?: (\d{1,2}:\d{2}))?[>\]]$/u.exec(said);
  const day = org && ymd(org[1], org[2], org[3]);
  if (day) return org[4] ? `${day}T${org[4].padStart(5, '0')}` : day;
  const slashed = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(said);
  if (slashed) return ymd(slashed[1], slashed[2], slashed[3]) ?? said;
  const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(said);
  if (dotted) return ymd(dotted[3], dotted[2], dotted[1]) ?? said;
  const month = (w) => MONTHS.get(w.toLowerCase().replace(/\.$/, ''));
  const dayFirst = /^(\d{1,2})\.? (\p{L}+\.?),? (\d{4})$/u.exec(said);
  if (dayFirst && month(dayFirst[2])) return ymd(dayFirst[3], month(dayFirst[2]), dayFirst[1]) ?? said;
  const monthFirst = /^(\p{L}+\.?) (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/u.exec(said);
  if (monthFirst && month(monthFirst[1])) return ymd(monthFirst[3], month(monthFirst[1]), monthFirst[2]) ?? said;
  return said;
}

// A name, or a list of names ({ name } entries as their name): one as a string, more as a list.
function authorOf(value) {
  const names = (Array.isArray(value) ? value : [value]).map((a) => (a && typeof a === 'object' ? a.name : a)).filter(isText).map((a) => a.trim());
  return names.length > 1 ? names : names[0];
}

const tagsOf = (value) => (Array.isArray(value) ? value : `${value}`.split(/[,;]/)).filter(isText).map((t) => t.trim());

/**
 * The doc with its title and meta in the one shape every importer gives: title trimmed, meta.lang a
 * BCP 47 tag, meta.author a string or list, meta.date ISO 8601 when it reads as a date, meta.tags a
 * list, aliases (language, creator, keywords, ...) under those names; any other meta key as it was.
 */
export function importMeta(doc) {
  if (!doc || typeof doc !== 'object') return doc;
  const { title, meta, ...rest } = doc;
  const out = {};
  if (typeof title === 'string' && title.trim()) out.title = title.trim();
  else if (title !== undefined && typeof title !== 'string') out.title = title;
  const given = meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : {};
  const fields = new Map();
  for (const [key, value] of Object.entries(given)) {
    const alias = Object.hasOwn(ALIASES, key) && !Object.hasOwn(given, ALIASES[key]) && !fields.has(ALIASES[key]);
    const name = alias ? ALIASES[key] : key;
    if (value === undefined) continue;
    if (name === 'lang' && isText(value)) fields.set(name, langTag(value));
    else if (name === 'date' && isText(value)) fields.set(name, isoDate(value));
    else if (name === 'author' && authorOf(value) !== undefined) fields.set(name, authorOf(value));
    else if (name === 'tags' && (typeof value === 'string' || Array.isArray(value))) {
      if (Array.isArray(value) || tagsOf(value).length) fields.set(name, tagsOf(value));
    } else if (!['lang', 'date', 'author'].includes(name) || value !== '') fields.set(name, value);
  }
  if (fields.size) out.meta = Object.fromEntries(fields);
  else if (meta !== undefined && (typeof meta !== 'object' || Array.isArray(meta))) out.meta = meta;
  return { ...out, ...rest };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const attrsOf = (tag) => new Map([...tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)].map((m) => [m[1].toLowerCase(), (m[2] ?? m[3] ?? m[4]).replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e) => ENTITIES[e])]));

/**
 * An HTML page's meta as importMeta reads it: <html lang> (else a content-language or dc.language
 * meta) as lang, <meta name="author"> as author, a date, dc.date or article:published_time meta as
 * date, keywords as tags. Only the page's head is read.
 */
export function htmlMeta(html) {
  const s = typeof html === 'string' ? html : '';
  const end = s.search(/<body[\s>]/i);
  const head = end === -1 ? s : s.slice(0, end);
  const meta = {};
  const root = /<html\b[^>]*>/i.exec(head);
  const rootLang = root && (attrsOf(root[0]).get('lang') ?? attrsOf(root[0]).get('xml:lang'));
  if (isText(rootLang)) meta.lang = rootLang;
  const FIELDS = { 'content-language': 'lang', 'dc.language': 'lang', author: 'author', 'dc.creator': 'author', date: 'date', 'dc.date': 'date', 'dcterms.date': 'date', 'article:published_time': 'date', keywords: 'tags' };
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrsOf(m[0]);
    const said = (a.get('name') ?? a.get('property') ?? a.get('http-equiv') ?? '').toLowerCase();
    const field = Object.hasOwn(FIELDS, said) ? FIELDS[said] : undefined;
    if (field && isText(a.get('content')) && meta[field] === undefined) meta[field] = a.get('content');
  }
  return meta;
}
