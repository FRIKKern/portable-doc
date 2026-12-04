// SPDX-License-Identifier: Apache-2.0
// date-format: with portable-doc.json's lint.dateFormat, each date in a doc's words written in another form
// (12/04/2026 where the team writes 2026-12-04) is named; lint --fix rewrites one that reads one way only, marks
// kept, a long form's month in the doc's meta.lang when Intl knows it. Code, links, ids and due: dates are left
// alone. Nothing Node-only, so the playground bundles it.

import { spots } from './lint-terms.js';

/** The forms lint.dateFormat may name, each with 4 December 2026 written in it. */
export const DATE_FORMATS = { iso: '2026-12-04', long: '4 December 2026', 'us-long': 'December 4, 2026', dmy: '04/12/2026', 'dmy-dot': '04.12.2026', mdy: '12/04/2026' };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NAME = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const TH = '(?:st|nd|rd|th)?';
const SP = '[ \\u00a0]';
// Each form read, every part a bounded run and no part repeated, so a scan is linear in the text: year first
// (2026-12-04), day and month either way (25/12/2026, 12.04.26), month first (Dec 4, 2026), day first (4 Dec 2026).
// A letter, digit, . / - or : beside it leaves it alone: versions, paths, times and due:2026-12-04.
const DATE = new RegExp(`(?<![\\p{L}\\p{N}./:-])(?:(\\d{4})([-/.])(\\d{1,2})\\2(\\d{1,2})|(\\d{1,2})([-/.])(\\d{1,2})\\6(\\d{4}|\\d{2})|${NAME}\\.?${SP}(\\d{1,2})${TH},?${SP}(\\d{4})|(\\d{1,2})${TH}\\.?${SP}${NAME}\\.?,?${SP}(\\d{4}))(?![\\p{L}\\p{N}]|[./:-]\\p{N})`, 'giu');
// A numeric form's separator and whether the day comes first.
const NUMERIC = { dmy: ['/', true], 'dmy-dot': ['.', true], mdy: ['/', false] };

const monthOf = (name) => MONTHS.findIndex((m) => m.slice(0, 3).toLowerCase() === name.slice(0, 3).toLowerCase()) + 1;
const day = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(2000 + (y % 400), m, 0)).getUTCDate() ? { y, m, d } : null);
const pad = (n) => String(n).padStart(2, '0');

// Month `m` in `lang` as a date writes it (desember for nb), English when Intl does not know the language.
function monthName(m, lang) {
  try {
    if (typeof lang === 'string' && Intl.DateTimeFormat.supportedLocalesOf([lang]).length) {
      const parts = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', timeZone: 'UTC' }).formatToParts(Date.UTC(2000, m - 1, 1));
      const name = parts.find((p) => p.type === 'month')?.value;
      if (name && !/\d/.test(name)) return name;
    }
  } catch {
    // A tag Intl refuses: English.
  }
  return MONTHS[m - 1];
}

function write({ y, m, d }, form, lang) {
  const year = String(y).padStart(4, '0');
  if (form === 'iso') return `${year}-${pad(m)}-${pad(d)}`;
  if (form === 'us-long') return `${MONTHS[m - 1]} ${d}, ${year}`;
  if (form === 'long') return `${d} ${monthName(m, lang)} ${year}`;
  const [sep, dayFirst] = NUMERIC[form];
  return dayFirst ? `${pad(d)}${sep}${pad(m)}${sep}${year}` : `${pad(m)}${sep}${pad(d)}${sep}${year}`;
}

// What one match `g` (match, then its 14 groups) is: { date }, { ambiguous: [a, b] }, { short } or null, not a date.
// A numeric date in the team's own separator is read in the team's order first.
function read(g, form) {
  const n = (i) => Number(g[i]);
  if (g[1]) return { date: day(n(1), n(3), n(4)) };
  if (g[9]) return { date: day(n(11), monthOf(g[9]), n(10)) };
  if (g[13]) return { date: day(n(14), monthOf(g[13]), n(12)) };
  const [a, b, y] = [n(5), n(7), n(8)];
  if (!day(2000, a, b) && !day(2000, b, a)) return null;
  if (g[8].length === 2) return { short: true };
  const own = NUMERIC[form];
  const mine = own && own[0] === g[6] ? (own[1] ? day(y, b, a) : day(y, a, b)) : null;
  if (mine) return { date: mine };
  if (a !== b && a <= 12 && b <= 12) return { ambiguous: [a, b] };
  return { date: a > 12 ? day(y, b, a) : day(y, a, b) };
}

// Link words are left alone: they name a page, and a link's own date is its title's.
const isLink = (n) => n.type === 'link' || (Array.isArray(n.marks) && n.marks.some((m) => m === 'link' || m?.type === 'link'));

// Each date under `blocks` not written in `form`: calls `found(path, hit, word, want)`, want the date in `form`, or
// undefined when it cannot be fixed (two readings, a two-digit year), with `word` the problem's message.
function eachDate(blocks, form, lang, show, found) {
  if (!Object.hasOwn(DATE_FORMATS, form)) return;
  const asked = `lint.dateFormat ${form}, as ${DATE_FORMATS[form]}`;
  for (const { path, holder, key } of spots(blocks, isLink)) {
    const text = holder[key].replace(DATE, (...g) => {
      const r = read(g, form);
      const hit = g[0];
      if (r === null || r.date === null) return hit;
      if (r.short) found(path, hit, `the date "${show(hit)}" has a two-digit year; write it in full in the team's form (${asked})`);
      else if (r.ambiguous) found(path, hit, `the date "${show(hit)}" could be ${r.ambiguous[0]} ${MONTHS[r.ambiguous[1] - 1]} or ${r.ambiguous[1]} ${MONTHS[r.ambiguous[0] - 1]}; write it in the team's form (${asked})`);
      else {
        const want = write(r.date, form, lang);
        if (want !== hit) return found(path, hit, `the date "${show(hit)}" is not in the team's form (${asked}); write "${show(want)}"`, want) ?? hit;
      }
      return hit;
    });
    if (text !== holder[key]) holder[key] = text;
  }
}

/** date-format's problems under `blocks`, with `form` a key of DATE_FORMATS (none when unset) and `lang` the doc's meta.lang. */
export function dateProblems(blocks, form, lang, show = String) {
  const out = [];
  eachDate(blocks, form, lang, show, (path, hit, message) => void out.push({ rule: 'date-format', path, message }));
  return out;
}

/** lint --fix for date-format, on `blocks` in place: each date that reads one way only written in `form`. [{ rule, path, message: 'from -> to' }]. */
export function fixDates(blocks, form, lang) {
  const fixes = [];
  eachDate(blocks, form, lang, String, (path, hit, message, want) => {
    if (want !== undefined) fixes.push({ rule: 'date-format', path, message: `${hit} -> ${want}` });
    return want;
  });
  return fixes;
}
