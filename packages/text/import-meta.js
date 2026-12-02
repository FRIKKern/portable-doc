// SPDX-License-Identifier: Apache-2.0
// The one mapping every importer gives a source's facts by, so a folder of mixed sources holds each
// fact in one place: title the doc's title; meta.lang a BCP 47 tag; meta.author a string, or a list
// when there are more; meta.date ISO 8601 when it reads as a date, else as written; meta.tags a
// list; meta.source where the doc came from. Any other key stays under meta as the importer named it.

import { numberText } from './number-text.js';

// A name a source gives a fact under, read as the doc's own name when the source has no key of that name.
const ALIASES = { language: 'lang', authors: 'author', creator: 'author', keywords: 'tags', revdate: 'date' };

// Language names (in English, in the language itself, and as LaTeX's babel names them) as their tags.
const LANGUAGES = Object.assign(Object.create(null), {
  arabic: 'ar', chinese: 'zh', czech: 'cs', danish: 'da', dansk: 'da', dutch: 'nl', nederlands: 'nl', english: 'en',
  finnish: 'fi', suomi: 'fi', french: 'fr', francais: 'fr', 'français': 'fr', german: 'de', ngerman: 'de', deutsch: 'de',
  greek: 'el', hebrew: 'he', icelandic: 'is', italian: 'it', italiano: 'it', japanese: 'ja', korean: 'ko',
  norwegian: 'nb', norsk: 'nb', 'bokmål': 'nb', bokmal: 'nb', nynorsk: 'nn', polish: 'pl', polski: 'pl',
  portuguese: 'pt', 'português': 'pt', russian: 'ru', spanish: 'es', 'español': 'es', espanol: 'es',
  swedish: 'sv', svenska: 'sv', turkish: 'tr', ukrainian: 'uk',
});
const TAG = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{1,8})*$/;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAY = /^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i;

const trimmed = (v) => (typeof v === 'string' ? v.trim() || undefined : v);
const pad = (n) => numberText(Number(n)).padStart(2, '0');

/** A language as its BCP 47 tag ('Norwegian' and 'norsk' as nb, 'nb_no' as nb-NO); one it cannot read stays as written. */
export function langTag(value) {
  const s = trimmed(value);
  if (typeof s !== 'string') return s;
  if (LANGUAGES[s.toLowerCase()]) return LANGUAGES[s.toLowerCase()];
  if (!TAG.test(s)) return s;
  const [first, ...rest] = s.split(/[-_]/);
  return [first.toLowerCase(), ...rest.map((p) => (p.length === 4 && /^[a-z]+$/i.test(p) ? p[0].toUpperCase() + p.slice(1).toLowerCase() : p.length === 2 ? p.toUpperCase() : p.toLowerCase()))].join('-');
}

// A month's number, 1 to 12, from its English name or a short form of three letters or more; else 0.
const monthOf = (w) => {
  const k = w.toLowerCase().replace(/\.$/, '');
  return k.length >= 3 ? MONTHS.findIndex((m) => m.startsWith(k)) + 1 : 0;
};
// YYYY-MM-DD (YYYY-MM without a day) when it is a day of the calendar, else undefined.
const ymd = (y, m, d) => {
  const [year, month, day] = [Number(y), Number(m), d === undefined ? 1 : Number(d)];
  const at = new Date(Date.UTC(year, month - 1, day));
  if (at.getUTCFullYear() !== year || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return undefined;
  return `${y}-${pad(month)}${d === undefined ? '' : `-${pad(day)}`}`;
};

/** A date as ISO 8601 ('2 December 2026', 'December 2, 2026', '2026/12/02' and Org's <2026-12-02 Wed> as 2026-12-02); one it cannot read stays as written. */
export function isoDate(value) {
  const s = trimmed(value);
  if (typeof s !== 'string' || /^\d{4}-\d{2}(?:-\d{2})?(?:T\S*)?$/.test(s)) return s;
  const org = /^[<[](\d{4})-(\d{2})-(\d{2})(?: [^\s\]>]+)?(?: (\d{1,2}):(\d{2}))?[>\]]$/.exec(s);
  if (org) return (ymd(org[1], org[2], org[3]) ?? s) + (org[4] ? `T${pad(org[4])}:${org[5]}` : '');
  const t = s.replace(WEEKDAY, '');
  const numeric = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(t);
  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th|\.)?\s+([A-Za-z]+\.?),?\s+(\d{4})$/.exec(t);
  const monthFirst = /^([A-Za-z]+\.?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(t);
  const monthOnly = /^([A-Za-z]+\.?),?\s+(\d{4})$/.exec(t);
  let out;
  if (numeric) out = ymd(numeric[1], numeric[2], numeric[3]);
  else if (dayFirst && monthOf(dayFirst[2])) out = ymd(dayFirst[3], monthOf(dayFirst[2]), dayFirst[1]);
  else if (monthFirst && monthOf(monthFirst[1])) out = ymd(monthFirst[3], monthOf(monthFirst[1]), monthFirst[2]);
  else if (monthOnly && monthOf(monthOnly[1])) out = ymd(monthOnly[2], monthOf(monthOnly[1]));
  return out ?? s;
}

/** Authors as one string, or a list of more than one; a list's { name } entries (as notebooks give them) by name. */
export function authorOf(value) {
  if (!Array.isArray(value)) return trimmed(value);
  const names = value.map((a) => trimmed(a && typeof a === 'object' ? a.name : a)).filter((a) => typeof a === 'string');
  return names.length > 1 ? names : names[0];
}

/** Tags as a list: a string split at its commas, each trimmed, blanks left out. */
export function tagList(value) {
  if (typeof value === 'string') return value.split(',').map((t) => t.trim()).filter(Boolean);
  return Array.isArray(value) ? value.map(trimmed).filter((t) => t !== undefined) : value;
}

const FORMS = { lang: langTag, author: authorOf, date: isoDate, tags: tagList, source: trimmed };

/**
 * A source's facts, { title?, lang?, author?, date?, tags?, source?, ...any other key } in the
 * source's order, as the doc's { title?, meta? }: each fact in its one form, a source's other name
 * for one (language, authors, creator, keywords, revdate) read as it when the source has no key of
 * that name, and every other key under meta as it is. An undefined or blank fact is left out.
 */
export function importFields(fields) {
  const facts = fields && typeof fields === 'object' ? fields : {};
  // Entries, not assignment, so a key such as __proto__ stays a key of its own.
  const entries = [];
  const named = new Set();
  for (const [key, value] of Object.entries(facts)) {
    if (key === 'title') continue;
    const alias = Object.hasOwn(ALIASES, key) && facts[ALIASES[key]] === undefined && !named.has(ALIASES[key]);
    const name = alias ? ALIASES[key] : key;
    const v = Object.hasOwn(FORMS, name) ? FORMS[name](value) : value;
    if (v === undefined) continue;
    named.add(name);
    entries.push([name, v]);
  }
  const meta = Object.fromEntries(entries);
  const title = typeof facts.title === 'string' ? facts.title.trim() : facts.title;
  return { ...(title === undefined || title === null || title === '' ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}) };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unescape = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (all, d, x, n) => (d || x ? String.fromCodePoint(Number.parseInt(d ?? x, d ? 10 : 16) % 0x110000) : Object.hasOwn(ENTITIES, n.toLowerCase()) ? ENTITIES[n.toLowerCase()] : all));
const ATTR = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
const attrsOf = (tag) => new Map([...tag.matchAll(ATTR)].map((a) => [a[1].toLowerCase(), unescape(a[2] ?? a[3] ?? a[4])]));
// <meta name>, property and http-equiv values a page states a fact by.
const HTML_META = {
  author: 'author', 'dc.creator': 'author', 'dcterms.creator': 'author',
  date: 'date', 'dc.date': 'date', 'dcterms.date': 'date', 'dcterms.created': 'date', 'article:published_time': 'date',
  keywords: 'tags', news_keywords: 'tags', 'article:tag': 'tags',
  'content-language': 'lang', 'dc.language': 'lang', 'dcterms.language': 'lang', language: 'lang',
};
// How much of a page is looked through for its head, so a huge page stays cheap.
const HEAD_READ = 262144;

/** What an HTML page's head states: <html lang> (else a content-language <meta>), and its author, date and keywords <meta> tags, as { lang?, author?, date?, tags? }. */
export function htmlFacts(html) {
  const s = typeof html === 'string' ? html.slice(0, HEAD_READ) : '';
  const body = s.search(/<body[\s>]/i);
  const head = body === -1 ? s : s.slice(0, body);
  const facts = {};
  const lang = /<html\b[^>]*>/i.exec(head);
  if (lang) facts.lang = attrsOf(lang[0]).get('lang') || undefined;
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const a = attrsOf(tag.slice(5));
    const said = (a.get('name') ?? a.get('property') ?? a.get('http-equiv') ?? '').toLowerCase();
    const key = Object.hasOwn(HTML_META, said) ? HTML_META[said] : undefined;
    const content = a.get('content')?.trim();
    if (!key || !content) continue;
    if (key === 'tags') facts.tags = [...(facts.tags ?? []), ...tagList(content)];
    else facts[key] ??= content;
  }
  return Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== undefined));
}
