// SPDX-License-Identifier: Apache-2.0
// fromBibtex: a BibTeX or BibLaTeX .bib file as a References doc, so [@key] citations have a doc to name.
// One pass over the text reads its entries:
//   @type{key, field = {value} | "value" | 1984 | macro # "more", ...}   an entry (`(` `)` as well)
//   @string{name = value}                                                  a macro, expanded where it is used
//   @comment and @preamble                                                 skipped, as is text outside an entry
// Each entry is one paragraph, its id the citation key (a key met again keeps its line, not the id), its
// words "Authors (year). Title. Venue." with more than three authors shortened to the first and "et al.",
// then its doi and url as links, kept as text and never fetched. The LaTeX in a value is decoded: accents
// (\"{o} to ö), \ss and its kin, text symbols ({\textquoteright} to ’, \ldots to …), \& and other escapes,
// \\ and \ as spaces, -- and ---, and braces ({Title} to Title). The paragraphs go by the first author's last name,
// then year, title and key. Every character the parse
// passes, every macro it expands and every entry it makes is charged to the import's work meter
// (import-work.js); where it runs out the rest of the text is one paragraph, with the budget notice.
// Nothing is fetched and nothing but the text is read.

import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/**
 * The work one entry costs over its characters: it is decoded, sorted and made a block, about what 256
 * bytes of text cost. So a file of more entries than the budget holds is cut, however short they are.
 */
export const ENTRY_WORK = 256;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ACCENT = { '"': '\u0308', "'": '\u0301', '`': '\u0300', '^': '\u0302', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030c', H: '\u030b', c: '\u0327', k: '\u0328', r: '\u030a', d: '\u0323', b: '\u0331' };
const LETTER = { LaTeXe: 'LaTeX2e', LaTeX: 'LaTeX', BibTeX: 'BibTeX', TeX: 'TeX', ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', i: 'ı', j: 'ȷ' };
// Text symbols a control word sets, as Zotero and other exporters write them: {\textquoteright} is ’, \ldots is ….
const SYMBOL = { textquoteleft: '‘', textquoteright: '’', textquotedblleft: '“', textquotedblright: '”', textendash: '–', textemdash: '—', textellipsis: '…', ldots: '…', dots: '…', textbullet: '•', textdegree: '°', copyright: '©', textregistered: '®', texttrademark: '™', pounds: '£', texteuro: '€', S: '§', P: '¶' };
const WORDS = { ...LETTER, ...SYMBOL };
// A control word for a letter or symbol, with the spaces after it and an empty {} that ends it.
const NAMED = new RegExp(`\\\\(${Object.keys(WORDS).join('|')})(?![A-Za-z])\\s*(?:\\{\\})?`, 'g');
const STOPS = new Set(' \t\n\r\f\v"#%\'(),={}@'.split(''));
const AND = /\s+and\s+/iy;
const isSpace = (c) => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f' || c === '\v';
// A character of a type, field or macro name, or of a number.
const isName = (c) => c !== undefined && !STOPS.has(c);
// The text a sort compares: no accents, no case.
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// A control symbol that is a space or nothing: \\ (a line break), \ and \, \; \: a space; \- \/ \@ \! nothing. One
// left-to-right pass, so \\ pairs up first and the \ of \\- or \\, never starts another. They turn into ~ and {},
// which end a command name as LaTeX does (\LaTeX\ is keeps its space, \o\-x is øx) and go later as a space and nothing.
const SPACING = /\\(\\|[\s,;:]|[-/@!])/g;

/** A value's LaTeX as plain text: spacing symbols, accents, letters, escapes, dashes and braces; spaces collapsed. */
export function decodeLatex(raw) {
  return raw
    .replace(SPACING, (_, c) => (c === '\\' || /[\s,;:]/.test(c) ? '~' : '{}'))
    .replace(/\\([uvHckrdb])(?:\s*\{\s*(\\[ij]|[A-Za-z])\s*\}|\s+([A-Za-z]))/g, (_, a, x, y) => (x ?? y).replace('\\', '') + ACCENT[a])
    .replace(/\\(["'`^~=.])\s*(?:\{\s*(\\[ij]|[A-Za-z])\s*\}|(\\[ij](?![A-Za-z])|[A-Za-z]))/g, (_, a, x, y) => (x ?? y).replace('\\', '') + ACCENT[a])
    .replace(NAMED, (_, w) => WORDS[w])
    .replace(/\\[A-Za-z]+\*?\s*/g, '')
    .replace(/(?<!\\)[{}]/g, '')
    .replace(/\\([&%$#_{}])/g, '$1')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/~/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFC');
}

/** `raw` split where `sep` (a sticky regex) matches outside braces, tried once at the start of each run of spaces. */
function splitTop(raw, sep) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let j = 0; j < raw.length; j++) {
    const c = raw[j];
    if (c === '{') depth++;
    else if (c === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0 && (c === ',' || (isSpace(c) && !isSpace(raw[j - 1])))) {
      sep.lastIndex = j;
      const m = sep.exec(raw);
      if (m) {
        parts.push(raw.slice(from, j));
        from = j + m[0].length;
        j = from - 1;
      }
    }
  }
  parts.push(raw.slice(from));
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** A name's last name: before the comma in "Last, First", else the last word of "First Last" ({a group} one word). */
function lastName(raw) {
  const [before, ...after] = splitTop(raw, /,/y);
  return decodeLatex(after.length ? before : splitTop(before ?? '', /\s+/y).at(-1) ?? '');
}

/** The authors as the line shows them: one, "A and B", "A, B and C", or past three "A et al."; and "others" as et al. */
function authorsOf(raw) {
  const names = splitTop(raw, AND);
  const others = names.length > 1 && names.at(-1).toLowerCase() === 'others';
  const last = (others ? names.slice(0, -1) : names).map(lastName).filter(Boolean);
  if (others || last.length > 3) return last.length ? `${last[0]} et al.` : '';
  return last.length > 1 ? `${last.slice(0, -1).join(', ')} and ${last.at(-1)}` : last[0] ?? '';
}

/**
 * A BibTeX or BibLaTeX file as { doc, notices }: a doc titled References, one paragraph per entry, its id
 * the citation key. `limits` as the other importers take them (importLimits), or the meter of an import
 * already under way. Never throws.
 */
export function fromBibtex(text, limits) {
  const meter = meterFor(limits);
  const src = typeof text === 'string' ? text : '';
  const macros = new Map(MONTHS.map((m) => [m.slice(0, 3).toLowerCase(), m]));
  const entries = [];
  let i = 0;
  let out = false;
  // Every step below draws on the meter: `take` charges it and says whether there is work left.
  const take = (n) => {
    if (!out && !meter.spend(n)) out = true;
    return !out;
  };
  const skipSpace = () => {
    while (i < src.length && isSpace(src[i]) && take(1)) i++;
  };
  const name = () => {
    const start = i;
    while (i < src.length && isName(src[i]) && take(1)) i++;
    return src.slice(start, i);
  };
  // A braced or quoted part from i, its raw text; an unclosed one runs to the end of the text.
  const part = (quoted) => {
    const start = ++i;
    let depth = quoted ? 0 : 1;
    while (i < src.length && take(1)) {
      const c = src[i++];
      if (c === '\\') i++;
      else if (c === '{') depth++;
      else if (c === '}' && depth > 0) depth--;
      if ((quoted && c === '"' && depth === 0) || (!quoted && depth === 0)) return src.slice(start, i - 1);
    }
    return src.slice(start, i);
  };
  // A field's value: its parts joined by #, macros expanded and charged their length.
  const value = () => {
    let v = '';
    for (;;) {
      skipSpace();
      const c = src[i];
      if (c === '{' || c === '"') v += part(c === '"');
      else if (isName(c)) {
        const m = name();
        const expanded = macros.get(m.toLowerCase()) ?? m;
        if (!take(expanded.length)) return v;
        v += expanded;
      } else return v;
      skipSpace();
      if (src[i] !== '#' || !take(1)) return v;
      i++;
    }
  };
  // Fields up to `close`, each handed to `put(name, raw)`; its raw value is charged again for its decoding.
  const fields = (close, put) => {
    while (i < src.length && take(1)) {
      skipSpace();
      if (src[i] === close) return void i++;
      if (src[i] === ',') {
        i++;
        continue;
      }
      const field = name().toLowerCase();
      skipSpace();
      if (src[i] !== '=' || !field) {
        i++;
        continue;
      }
      i++;
      const raw = value();
      if (take(raw.length)) put(field, raw);
    }
  };
  let stop = -1;
  while (i < src.length) {
    // Text outside an entry is a comment: passed over, and charged.
    const at = src.indexOf('@', i);
    if (!take((at === -1 ? src.length : at + 1) - i)) {
      stop = i;
      break;
    }
    if (at === -1) break;
    i = at + 1;
    const type = name().toLowerCase();
    skipSpace();
    const open = src[i];
    if (open !== '{' && open !== '(') continue;
    const close = open === '{' ? '}' : ')';
    if ((type === 'comment' || type === 'preamble') && open === '{') part(false);
    else if (type === 'comment' || type === 'preamble') {
      i++;
      fields(close, () => {});
    } else if (type === 'string') {
      i++;
      fields(close, (field, raw) => macros.set(field, raw));
    } else if (take(ENTRY_WORK)) {
      i++;
      const start = i;
      while (i < src.length && src[i] !== ',' && src[i] !== close && take(1)) i++;
      const entry = { key: src.slice(start, i).trim(), fields: new Map() };
      fields(close, (field, raw) => entry.fields.set(field, raw));
      if (!out && entry.key) entries.push(entry);
    }
    if (out) {
      stop = at;
      break;
    }
  }
  const blocks = [];
  const ids = new Set();
  const rows = entries.map((e) => {
    // A key met again, in file order, keeps its line but not the id.
    const id = e.key && !ids.has(e.key) ? e.key : null;
    if (id) ids.add(id);
    const f = (k) => (e.fields.has(k) ? decodeLatex(e.fields.get(k)) : '');
    // An address keeps its ~ and dashes: only its braces, escapes and spaces go.
    const address = (k) => (e.fields.get(k) ?? '').replace(/(?<!\\)[{}]/g, '').replace(/\\([&%$#_{}~])/g, '$1').replace(/\s/g, '');
    const people = e.fields.get('author') ?? e.fields.get('editor') ?? '';
    const authors = authorsOf(people);
    const year = f('year') || f('date').slice(0, 4);
    const title = f('title');
    const venue = ['journal', 'journaltitle', 'booktitle', 'publisher', 'school', 'institution', 'organization', 'howpublished'].map(f).find(Boolean) ?? '';
    const head = authors ? `${authors}${year ? ` (${year})` : ''}` : year ? `(${year})` : '';
    const words = [head, title, venue].filter(Boolean).map((p) => (/[.?!]$/.test(p) ? p : `${p}.`)).join(' ') || e.key;
    const doi = address('doi');
    const links = [doi && (/^https?:/i.test(doi) ? doi : `https://doi.org/${doi}`), address('url')].filter(Boolean);
    const sort = [lastName(splitTop(people, AND)[0] ?? '') || title, year, title, e.key].map(fold).join('\u0000');
    return { id, words, links, sort };
  });
  rows.sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0));
  for (const row of rows) {
    const content = [{ type: 'text', value: row.words }];
    for (const href of row.links) {
      content.push({ type: 'text', value: ' ' });
      // An address the doc may not hold (javascript:) stays as its words.
      content.push(safeUrl(href) ? { type: 'link', href, children: [{ type: 'text', value: href }] } : { type: 'text', value: href });
    }
    blocks.push({ type: 'paragraph', ...(row.id ? { id: row.id } : {}), content });
  }
  const notices = [];
  if (stop >= 0) {
    // Out of budget: the rest of the text, as it is, one paragraph.
    const rest = src.slice(stop).replace(/\s+/g, ' ').trim();
    if (rest) blocks.push({ type: 'paragraph', content: [{ type: 'text', value: rest }] });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - (rest ? 1 : 0)}`, src.slice(0, stop).split('\n').length, src.slice(stop).split('\n').length));
  }
  return { doc: importMeta({ title: 'References', blocks }), notices };
}
