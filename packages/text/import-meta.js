// One mapping every importer uses for what a source says about itself, so a folder of mixed
// sources has its title, language, author, date, tags and origin in the same doc fields:
//   title          a trimmed string
//   meta.lang      a BCP 47 tag (nb, en-US); a language name it knows (Norwegian, norsk) as its tag
//   meta.author    a string, or a list when the source gives more than one
//   meta.date      ISO 8601 (2026-12-02) when it reads as a day, else kept as written
//   meta.tags      a list; one string is split at its commas
//   meta.source    where the doc came from, as the importer gives it
// A source's own name for a field (language, creator, authors, keywords) moves to the doc's name
// when the doc's name is not set too; every other meta key stays as it was.

const ALIASES = { language: 'lang', creator: 'author', authors: 'author', keywords: 'tags' };
const NAMES = {
  english: 'en', norwegian: 'nb', norsk: 'nb', bokmål: 'nb', bokmal: 'nb', nynorsk: 'nn', swedish: 'sv', svenska: 'sv',
  danish: 'da', dansk: 'da', german: 'de', deutsch: 'de', ngerman: 'de', french: 'fr', français: 'fr', francais: 'fr',
  spanish: 'es', español: 'es', italian: 'it', dutch: 'nl', finnish: 'fi', suomi: 'fi', portuguese: 'pt', polish: 'pl',
  japanese: 'ja', chinese: 'zh', russian: 'ru', british: 'en-GB', american: 'en-US',
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TAG = /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i;

/** A language tag or name as a BCP 47 tag (language lower, script title, region upper); else as written. */
export function langTag(value) {
  const said = value.trim();
  const named = NAMES[said.toLowerCase()];
  if (named) return named;
  const tag = said.replace(/_/g, '-');
  if (!TAG.test(tag)) return said;
  return tag.split('-').map((p, i) => (i === 0 ? p.toLowerCase() : p.length === 2 ? p.toUpperCase() : p.length === 4 ? p[0].toUpperCase() + p.slice(1).toLowerCase() : p.toLowerCase())).join('-');
}

// The day as YYYY-MM-DD, or undefined when there is no such day (31 February, month 13).
const day = (y, m, d) => {
  const at = new Date(Date.UTC(+y, m - 1, +d));
  return at.getUTCFullYear() === +y && at.getUTCMonth() === m - 1 && at.getUTCDate() === +d ? at.toISOString().slice(0, 10) : undefined;
};
const month = (name) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/** A date as ISO 8601: 2026-12-02 (a time after it kept), 2 December 2026, December 2, 2026, Org's <2026-12-02 Wed>; else as written. */
export function isoDate(value) {
  const said = value.trim();
  let m = /^[<[]?(\d{4})-(\d{2})-(\d{2})(?: [A-Za-z]{2,3}\.?)?[>\]]?$/.exec(said);
  if (m) return day(m[1], +m[2], m[3]) ?? said;
  if (/^\d{4}-\d{2}-\d{2}T/.test(said)) return said;
  m = /^(\d{1,2})\.? ([A-Za-z]{3,9})\.?,? (\d{4})$/.exec(said);
  if (m && month(m[2])) return day(m[3], month(m[2]), m[1]) ?? said;
  m = /^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(said);
  if (m && month(m[1])) return day(m[3], month(m[1]), m[2]) ?? said;
  return said;
}

const FIELDS = {
  lang: (v) => (typeof v === 'string' ? langTag(v) : v),
  date: (v) => (typeof v === 'string' ? isoDate(v) : v),
  author: (v) => (Array.isArray(v) && v.length === 1 && typeof v[0] === 'string' ? v[0] : v),
  tags: (v) => (typeof v === 'string' ? v.split(',').map((t) => t.trim()).filter(Boolean) : v),
};

/**
 * A doc with its title and meta in the shared fields above, title first and meta next; the doc
 * itself is not changed. A meta left empty is dropped.
 */
export function importMeta(doc) {
  const { title, meta, ...rest } = doc;
  const out = {};
  for (const [key, value] of Object.entries(meta ?? {})) {
    const name = Object.hasOwn(ALIASES, key) && !Object.hasOwn(meta, ALIASES[key]) ? ALIASES[key] : key;
    out[name] = Object.hasOwn(FIELDS, name) ? FIELDS[name](value) : value;
  }
  const named = typeof title === 'string' ? title.trim() : title;
  return { ...(named === undefined ? {} : { title: named }), ...(Object.keys(out).length ? { meta: out } : {}), ...rest };
}
