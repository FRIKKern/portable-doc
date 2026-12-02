// SPDX-License-Identifier: Apache-2.0
// One mapping of a source's metadata to a doc's fields, used by every importer: title; meta.lang a
// language tag (a language's name, Norwegian, as its tag, nb); meta.author a string or a list;
// meta.date ISO 8601 when it reads as a date, else as written; meta.tags a list; meta.source where it
// came from. Any other key stays under meta as written. pageMeta reads an HTML page's head.

const NAMES = {
  english: 'en', norwegian: 'nb', norsk: 'nb', bokmål: 'nb', bokmal: 'nb', nynorsk: 'nn', swedish: 'sv', svenska: 'sv',
  danish: 'da', dansk: 'da', finnish: 'fi', suomi: 'fi', icelandic: 'is', german: 'de', deutsch: 'de', french: 'fr',
  français: 'fr', spanish: 'es', español: 'es', italian: 'it', italiano: 'it', dutch: 'nl', portuguese: 'pt',
  polish: 'pl', russian: 'ru', japanese: 'ja', chinese: 'zh', korean: 'ko', arabic: 'ar', hebrew: 'he',
};
const TAG = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{1,8})*$/;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DAY_FIRST = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?\\.? ${MONTH},? (\\d{4})$`, 'i');
const MONTH_FIRST = new RegExp(`^${MONTH} (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})$`, 'i');
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
// An Org timestamp, <2026-12-02 Wed> or [2026-12-02 Wed 10:30].
const ORG = /^[<[](\d{4})-(\d{2})-(\d{2})(?: [^\d\s>\]]+)?(?: (\d{1,2}):(\d{2}))?[>\]]$/;

/** `s` as a language tag: a tag with its case set (nb_no as nb-NO), a known name as its tag, else as written. */
export function langTag(s) {
  const v = s.trim();
  if (TAG.test(v)) return v.split(/[-_]/).map((p, i) => (i === 0 ? p.toLowerCase() : p.length === 2 ? p.toUpperCase() : p.length === 4 && /^[a-z]+$/i.test(p) ? p[0].toUpperCase() + p.slice(1).toLowerCase() : p.toLowerCase())).join('-');
  return NAMES[v.toLowerCase()] ?? v;
}

const two = (n) => String(n).padStart(2, '0');
// YYYY-MM-DD, or undefined when there is no such day.
function day(y, m, d) {
  const t = new Date(Date.UTC(+y, +m - 1, +d));
  return t.getUTCFullYear() === +y && t.getUTCMonth() === +m - 1 && t.getUTCDate() === +d ? `${y}-${two(m)}-${two(d)}` : undefined;
}

/** `s` as an ISO 8601 date (2 December 2026, Dec 2, 2026, 2026/12/02 or <2026-12-02 Wed> as 2026-12-02), else as written. */
export function isoDate(s) {
  const v = s.trim().replace(/\s+/g, ' ');
  const iso = ISO.exec(v);
  if (iso) return day(iso[1], iso[2], iso[3]) ? v : s;
  const org = ORG.exec(v);
  if (org) return (day(org[1], org[2], org[3]) && `${day(org[1], org[2], org[3])}${org[4] ? `T${two(org[4])}:${org[5]}` : ''}`) || s;
  const plain = v.replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,? /i, '');
  const slash = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(plain);
  const df = DAY_FIRST.exec(plain);
  const mf = MONTH_FIRST.exec(plain);
  const month = (name) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  return (slash ? day(slash[1], slash[2], slash[3]) : df ? day(df[3], month(df[2]), df[1]) : mf ? day(mf[3], month(mf[1]), mf[2]) : undefined) ?? s;
}

const text = (v) => (typeof v === 'string' ? v.trim() : v && typeof v === 'object' && typeof v.name === 'string' ? v.name.trim() : '');
const list = (v) => (Array.isArray(v) ? v : [v]).map(text).filter(Boolean);

// Each field's other names in a source, read when the field itself is not given.
const ALIASES = { lang: ['language'], author: ['authors', 'creator'], tags: ['keywords'] };
const FIELDS = {
  lang: (v) => (typeof v === 'string' && v.trim() ? langTag(v) : v),
  author: (v) => {
    if (typeof v !== 'string' && !Array.isArray(v)) return text(v) || v;
    const names = list(v);
    return names.length > 1 ? names : names[0];
  },
  date: (v) => (typeof v === 'string' && v.trim() ? isoDate(v) : v),
  tags: (v) => (typeof v === 'string' ? v.split(',').map((t) => t.trim()).filter(Boolean) : Array.isArray(v) ? list(v) : v),
  source: (v) => (typeof v === 'string' ? v.trim() : v),
};

/**
 * A source's metadata `fields` ({ title, lang, author, date, tags, source, ...any other key }, each
 * importer's own names mapped to these; language, authors or creator, and keywords read too) as the
 * doc's { title?, meta? }: title trimmed, the fields mapped as above, empty ones left out, the rest as written.
 */
export function importMeta(fields = {}) {
  const { title, ...rest } = fields;
  const meta = {};
  for (const [key, value] of Object.entries(rest)) {
    const field = Object.keys(ALIASES).find((f) => ALIASES[f].includes(key) && rest[f] === undefined && ALIASES[f].find((a) => rest[a] !== undefined) === key);
    const name = field ?? key;
    const v = FIELDS[name] ? FIELDS[name](value) : value;
    if (v === undefined || (FIELDS[name] && (v === '' || (Array.isArray(v) && !v.length)))) continue;
    meta[name] = v;
  }
  const named = typeof title === 'string' ? title.trim() : title;
  return { ...(named === undefined || named === '' ? {} : { title: named }), ...(Object.keys(meta).length ? { meta } : {}) };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (m, hex, dec, name) => (hex || dec ? String.fromCodePoint(Math.min(parseInt(hex ?? dec, hex ? 16 : 10), 0x10ffff)) : ENTITIES[name.toLowerCase()] ?? m));
const attrsOf = (tag) => Object.fromEntries([...tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)].map((m) => [m[1].toLowerCase(), unescape(m[2] ?? m[3] ?? m[4])]));
// <meta name|property|http-equiv> values read as each field, first found wins.
const HEAD = { lang: ['content-language', 'dc.language', 'dcterms.language'], author: ['author', 'dc.creator', 'dcterms.creator', 'article:author'], date: ['date', 'dc.date', 'dcterms.date', 'dcterms.created', 'article:published_time'], tags: ['keywords', 'article:tag'] };

/** An HTML page's head as fields for importMeta: <html lang> (else a content-language meta), and author, date and keywords metas. */
export function pageMeta(html) {
  const s = typeof html === 'string' ? html : '';
  const body = s.search(/<body[\s>]/i);
  const head = (body === -1 ? s : s.slice(0, body)).slice(0, 1 << 20);
  const out = {};
  const root = /<html\b([^>]*)>/i.exec(head);
  const lang = root && attrsOf(root[1]).lang?.trim();
  if (lang && TAG.test(lang)) out.lang = lang;
  for (const m of head.matchAll(/<meta\b([^>]*)>/gi)) {
    const a = attrsOf(m[1]);
    const name = (a.name ?? a.property ?? a['http-equiv'] ?? '').toLowerCase();
    const field = Object.keys(HEAD).find((f) => HEAD[f].includes(name));
    const content = a.content?.trim();
    if (!field || !content || (out[field] !== undefined && field !== 'tags')) continue;
    out[field] = field === 'tags' && out.tags !== undefined ? `${out.tags}, ${content}` : content;
  }
  return out;
}
