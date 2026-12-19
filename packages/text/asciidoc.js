// SPDX-License-Identifier: Apache-2.0
// toAsciiDoc: a PortableDoc document as AsciiDoc, for Asciidoctor and Antora. Each field is read as
// the plain-text writer reads it, as toOrg does, so the word test (writers-keep-words.test.mjs)
// holds this writer to the same words. Inline marks are written as placeholders first; one pass
// over each run of text then picks *b* or **b** (the second inside a word) and puts a backslash
// before the doc's own * _ ` # ^ ~ + only where it could open a mark that closes later. A line
// AsciiDoc would read as a block (a list item, a heading, a title, an attribute line) opens with
// {empty}; macros, attribute references, cross references and anchors in the words get a backslash.
// A line that would be a preprocessor directive (include::x[], ifdef::…) gets one too, code included.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// Placeholders: OPEN or CLOSE and a mark's key; LIT…END our own syntax, written as is.
const OPEN = '\u0001';
const CLOSE = '\u0002';
const LIT = '\u0003';
const END = '\u0004';
const lit = (s) => `${LIT}${s}${END}`;
// Each mark's key: its character and the role it is written with.
const MARK = { '*': ['*', ''], _: ['_', ''], C: ['`', ''], S: ['#', 'line-through'], U: ['#', 'underline'] };
// A mark written single (constrained) cannot open after these, nor close before a word character.
const BEFORE = /[\p{L}\p{N}_;:}]/u;
const AFTER = /[\p{L}\p{N}_]/u;
const USER = '*_`#^~+';
// The doc's own backslash, as a LIT token of its own, so finish can tell it from the ones esc writes.
const SLASH = lit('\\');
// What fromAsciiDoc reads a backslash before as an escape, dropping the backslash: one of these
// characters, a (( or a macro name. A doc's own backslash just before one is written as &#92;.
const ESCAPES = /^(?:[*_`<#+\\[\]~^&]|\(\(|(?:link|mailto|xref|image|icon|footnote|footnoteref|kbd|btn|menu|pass|stem|latexmath|asciimath|anchor|indexterm2?|https?|ftp|irc|file):)/;
// The longest of those: footnoteref: is 12 characters.
const ESCAPE_LOOK = 12;
// A bare address as fromAsciiDoc reads one, whole and escapes and all, outside a link's words: its
// scheme after no word character and no backslash (\https: is escMacros' escape, which import reads as
// words), or first in a mark's words; then up to a space, [ ] < or >, less the punctuation it ends in.
const SCHEMES = ['https://', 'http://', 'ftp://', 'irc://'];
const NOT_BEFORE = /[\p{L}\p{N}_\\]/u;
const ADDRESS_STOP = /[\s[\]<>]/;
const ADDRESS_LAST = /[^\s[\]<>.,;:!?)'"]/;
// In the text finish reads bare addresses in, each of the doc's own backslashes: no word, no space and
// no backslash, so it neither starts an address nor ends one early, as \ or &#92; is written in one.
const SLASH_SEEN = '%';

const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
const visible = (raw) => raw.replace(/[\u0001\u0002][\s\S]/g, '').replace(/[\u0003\u0004]/g, '');
/** `raw` with `f` applied to the doc's own words in it, not to marks or our own syntax. */
const userMap = (raw, f) => raw.split(/([\u0001\u0002][\s\S]|\u0003[^\u0004]*\u0004)/).map((p, i) => (i % 2 ? p : f(p))).join('');

// Inline macros and addresses with words, which a backslash before them keeps as text: a name and its
// colon, then a [ before the next space. Where a [ comes is read once from the end (bracketAhead), as
// a lookahead to it from each name read the rest of the words again: link:link:link:… took seconds.
const MACROS = /(^|[^\p{L}\p{N}_\\])(?=(?:link|mailto|xref|image|icon|footnote|footnoteref|kbd|btn|menu|pass|stem|latexmath|asciimath|anchor|indexterm2?|https?|ftp|irc|file):)/gu;
/** For each place in `s`, whether a [ comes there or after it before any space (/\S*?\[/ from it). */
function bracketAhead(s) {
  const ahead = new Uint8Array(s.length + 1);
  for (let i = s.length - 1; i >= 0; i--) ahead[i] = s[i] === '[' ? 1 : /\s/.test(s[i]) ? 0 : ahead[i + 1];
  return ahead;
}
function escMacros(s) {
  let ahead;
  return s.replace(MACROS, (m, before, at) => ((ahead ??= bracketAhead(s))[at + before.length] ? `${before}\\` : m));
}
/**
 * A backslash before each `open` with a `close` after it on its line, as /open(?=[^\n]*close)/g: from the
 * line's last `close` back, none is escaped. A lookahead from each read the line again: <<<<… took seconds.
 */
const escOpen = (s, open, close) =>
  s
    .split('\n')
    .map((line) => {
      const last = line.lastIndexOf(close);
      let out = '';
      let from = 0;
      for (let i = line.indexOf(open); i !== -1 && i + open.length <= last; i = line.indexOf(open, from)) {
        out += `${line.slice(from, i)}\\${open}`;
        from = i + open.length;
      }
      return out + line.slice(from);
    })
    .join('\n');
/**
 * The doc's words as AsciiDoc text: our placeholders out, and each macro, {name}, &entity;, <<, [[ and ((
 * kept as written. `decoded` is false for a line import reads as is (see finish): its backslashes stay text.
 */
function esc(s, decoded = true) {
  const plain = str(s).replace(/[\u0001-\u0004]/g, '');
  // A line import reads as is keeps its words as written: a backslash there would read back as one.
  const words = (decoded ? escMacros(plain.replace(/\\/g, SLASH)) : plain)
    .replace(/\{(?=[\w-]+\})/g, '\\{')
    .replace(/&(?=(?:[a-zA-Z][a-zA-Z]+\d{0,2}|#\d{2,6}|#x[\da-fA-F]{2,5});)/g, '\\&');
  return escOpen(escOpen(escOpen(words, '<<', '>>'), '[[', ']]'), '((', '))')
    .replace(/(\S)(:{2,4}|;;)(?=[ \t]|$)/gm, (m, a, b) => `${a}${b[0]}{empty}${b.slice(1)}`);
}

/**
 * Marks `bare` on each of the doc's own backslashes (a LIT of one \) that fromAsciiDoc reads inside a
 * bare address: import reads one whole, so its backslashes stay as written, never &#92;. The run is
 * read as import reads it, marks and our own syntax in place, in one pass:
 * - a * or _ mark's words are read from their start, as a run of their own, so an address can open
 *   first in them, and one opened in them ends with them;
 * - an address already running reads on through a mark it meets, its opener, words and end;
 * - a link's words (link:u[…], xref:u[…], mailto:u[…], <<id,…>>), where import reads no address, are
 *   read as spaces.
 */
function inAddress(toks) {
  const parts = [];
  const at = [];
  let length = 0;
  // The link words and footnote texts open here, innermost last, and how many are link words.
  const open = [];
  let linkWords = 0;
  // Each * or _ mark's words: where they start, and where its end is, by where they start.
  const marks = [];
  const ends = new Map();
  // Each code span's words: where they start, and where its closing ` ends.
  let codeFrom = -1;
  const codes = new Map();
  for (const t of toks) {
    at.push(length);
    let part;
    if (t.k === OPEN) part = MARK[t.key][1] ? `[.${MARK[t.key][1]}]${MARK[t.key][0]}` : MARK[t.key][0];
    else if (t.k === CLOSE) part = MARK[t.key][0];
    else if (t.k === '') part = t.ch;
    else if (t.s === '\\') part = SLASH_SEEN;
    else {
      part = t.s;
      if (t.s === ']' || t.s === '>>') linkWords -= open.pop() ? 1 : 0;
      else if (t.s.endsWith('[') || (t.s.startsWith('<<') && t.s.endsWith(','))) {
        const link = !t.s.startsWith('footnote:');
        open.push(link);
        if (link) linkWords++;
      }
    }
    // In a link's words import reads no bare address: they are read as spaces here.
    if (linkWords > 0 && t.k !== LIT) part = ' '.repeat(part.length);
    parts.push(part);
    length += part.length;
    // Only * and _ have words of their own: [.role]# spans are read in the run, code as code.
    if (t.k === OPEN && (t.key === '*' || t.key === '_')) marks.push(length);
    else if (t.k === CLOSE && (t.key === '*' || t.key === '_') && marks.length) ends.set(marks.pop(), length - part.length);
    else if (t.k === OPEN && t.key === 'C') codeFrom = length;
    else if (t.k === CLOSE && t.key === 'C' && codeFrom !== -1) {
      codes.set(codeFrom, length);
      codeFrom = -1;
    }
  }
  const seen = parts.join('');
  // The ends of the marks whose words the scan is in, innermost last.
  const inside = [];
  // Where the code span the scan is in ends: import reads code as code, so no address opens in it.
  let codeEnd = -1;
  let k = 0;
  for (let i = 0; i < seen.length; i++) {
    while (inside.length && inside.at(-1) <= i) inside.pop();
    if (ends.has(i)) inside.push(ends.get(i));
    if (codes.has(i)) codeEnd = codes.get(i);
    const first = ends.has(i);
    const scheme = i < codeEnd || (!first && NOT_BEFORE.test(seen[i - 1] ?? ' ')) ? undefined : SCHEMES.find((x) => seen.startsWith(x, i));
    if (!scheme) continue;
    // To a stop, or the end of the mark it opened in, then back over the punctuation it ends in.
    const cap = inside.length ? inside.at(-1) : seen.length;
    let end = i + scheme.length;
    while (end < cap && !ADDRESS_STOP.test(seen[end])) end++;
    while (end > i + scheme.length && !ADDRESS_LAST.test(seen[end - 1])) end--;
    while (k < toks.length && at[k] < i) k++;
    for (; k < toks.length && at[k] < end; k++) {
      toks[k].address = true;
      if (toks[k].k === LIT && toks[k].s === '\\') toks[k].bare = true;
    }
    // Marks the address read through are no marks to import: their words are its.
    i = end - 1;
  }
}

/**
 * A run of text with its placeholders written: each mark single, or double where a word touches it,
 * and a backslash before each of the doc's own mark characters that could open a mark. `decoded` is
 * false for a line import reads as is (the doc's = title, an image's .title as its alt): there the
 * doc's own backslashes stay backslashes, as an &#92; would read back as those five characters.
 */
// The macro names import reads, and opens after a word too: link: mailto: xref:.
const READ_NAMES = /(?:link|mailto|xref):/g;
const NAME_WORD = /[\p{L}\p{N}_]/u;
// A line import keeps as its words, read as a term:: or term;; line (asciidoc-import's DESCRIPTION).
const KEPT_LINE = /\S(?::{2,4}|;;)(?:[ \t]|$)/;

/**
 * The macro names fromAsciiDoc now reads just after a word, as Asciidoctor does (blink:x[y] is b and a
 * link), which esc, as on main, leaves as written there: so main read them as words. Each one the doc
 * holds gets a backslash (`esc` on its first token), so it still reads back as words, where import
 * would read the macro and main did not:
 * - link:, mailto: or xref:, all of it the doc's own words (our own macros are literals);
 * - just after a word character: a letter, digit or _, the doc's own or a mark's closer (_a_link:x[y]),
 *   never first in a mark's words, where import and main read it alike;
 * - with a [ before the next space and before the end of the mark whose words it is in, as import
 *   reads a * or _ mark's words as a run of their own (a [ past that edge gives it no words);
 * - in no bare address import reads (there it is the address's), no code, and on no line import keeps
 *   as its words (a term:: line).
 * Everything else is left as esc writes it, as on main. One pass each way.
 */
function escSplitMacros(toks) {
  let vis = '';
  const owner = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const v = t.k === LIT ? (t.s === '\\' ? SLASH_SEEN : t.s) : t.k === OPEN ? `${MARK[t.key][1] ? '[' : ''}${MARK[t.key][0]}` : t.k === CLOSE ? MARK[t.key][0] : t.ch;
    for (let j = 0; j < v.length; j++) owner.push(i);
    vis += v;
  }
  const n = vis.length;
  // Where the * or _ mark whose words each place is in ends (n outside any), and whether a code mark holds it.
  const runEnd = new Int32Array(n).fill(n);
  const inCode = new Uint8Array(n);
  const stack = [];
  let code = 0;
  for (let at = 0; at < n;) {
    const t = toks[owner[at]];
    const len = t.k === LIT ? t.s.length : t.k === OPEN && MARK[t.key][1] ? 2 : 1;
    if (t.k === CLOSE && (t.key === '*' || t.key === '_')) {
      const open = stack.pop();
      if (open !== undefined) for (let k = open; k < at; k++) if (runEnd[k] === n) runEnd[k] = at;
    }
    if (t.k === CLOSE && t.key === 'C') code = Math.max(0, code - 1);
    for (let k = at; k < at + len; k++) inCode[k] = code > 0 ? 1 : 0;
    if (t.k === OPEN && (t.key === '*' || t.key === '_')) stack.push(at + len);
    if (t.k === OPEN && t.key === 'C') code++;
    at += len;
  }
  // The first [ and the first white space at each place or after it.
  const bracket = new Int32Array(n + 1).fill(n);
  const space = new Int32Array(n + 1).fill(n);
  for (let k = n - 1; k >= 0; k--) {
    bracket[k] = vis[k] === '[' ? k : bracket[k + 1];
    space[k] = /\s/.test(vis[k]) ? k : space[k + 1];
  }
  // Where each line starts and whether import keeps it as its words.
  const keptLine = new Uint8Array(n);
  for (let from = 0; from < n;) {
    const nl = vis.indexOf('\n', from);
    const to = nl === -1 ? n : nl;
    if (KEPT_LINE.test(vis.slice(from, to))) keptLine.fill(1, from, to);
    from = to + 1;
  }
  const names = [];
  READ_NAMES.lastIndex = 0;
  for (let m = READ_NAMES.exec(vis); m; m = READ_NAMES.exec(vis)) {
    const at = m.index;
    let own = true;
    for (let k = at; k < at + m[0].length && own; k++) own = toks[owner[k]].k === '';
    const prev = at > 0 ? toks[owner[at - 1]] : null;
    if (!own || !prev || prev.k === OPEN || !NAME_WORD.test(vis[at - 1])) continue;
    if (!(bracket[at] < Math.min(space[at], runEnd[at])) || inCode[at] || keptLine[at]) continue;
    names.push(owner[at]);
  }
  // Bare addresses as main finds them (its backslashes stay as written there), and a name in one is the address's.
  inAddress(toks);
  for (const k of names) if (!toks[k].address) toks[k].esc = true;
}

function finish(raw, decoded = true) {
  const toks = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === OPEN || ch === CLOSE) toks.push({ k: ch, key: raw[++i] });
    else if (ch === LIT) {
      const end = raw.indexOf(END, i) === -1 ? raw.length : raw.indexOf(END, i);
      toks.push({ k: LIT, s: raw.slice(i + 1, end) });
      i = end;
    } else toks.push({ k: '', ch });
  }
  // A doc's own macro name escaped across leaves (escSplitMacros) is written after its backslash, so the
  // marks and references around it are decided seeing that backslash.
  if (decoded) escSplitMacros(toks);
  const first = (t) => (!t ? '' : t.esc ? '\\' : t.k === LIT ? (t.s[0] ?? '') : t.k === OPEN ? (MARK[t.key][1] ? '[' : MARK[t.key][0]) : t.k === CLOSE ? MARK[t.key][0] : t.ch);
  const last = (t) => (!t ? '' : t.ref ? ';' : t.k === LIT ? (t.s.at(-1) ?? '') : t.k === '' ? t.ch : MARK[t.key][0]);
  // Whether `t` closes a mark written with `ch`.
  const closes = (t, ch) => t?.k === CLOSE && MARK[t.key][0] === ch;
  const has = (t, ch) => (t.k === LIT ? t.s.includes(ch) : first(t) === ch || last(t) === ch);
  // The last place each character could close a single mark, and the last place it stands twice.
  const closeAt = {};
  const pairAt = {};
  toks.forEach((t, i) => {
    for (const ch of USER) {
      if (!has(t, ch)) continue;
      if (i > 0 && !/\s/.test(last(toks[i - 1])) && !AFTER.test(first(toks[i + 1]))) closeAt[ch] = i;
      if (t.k === LIT || first(toks[i + 1]) === ch) pairAt[ch] = i;
    }
  });
  // The first characters written after token `i`, up to ESCAPE_LOOK of them: a mark's opener or closer
  // starts with one ESCAPES holds, so the words stop there. Each token adds at least one character.
  const ahead = (i) => {
    let s = '';
    for (let k = i + 1; k < toks.length && s.length < ESCAPE_LOOK; k++) {
      const t = toks[k];
      if (t.k === LIT) s += t.s.slice(0, ESCAPE_LOOK);
      else if (t.k === '') s += t.esc ? `\\${t.ch}` : t.ch;
      else return s + first(t);
    }
    return s;
  };
  // The doc's own backslashes import would read as an escape and drop (a\ then *b* written a\*b*
  // read as a*b*): each is written &#92;, read before the marks, as its ; is no word to a mark after it.
  toks.forEach((t, i) => {
    if (decoded && t.k === LIT && t.s === '\\' && !t.bare && ESCAPES.test(ahead(i))) t.ref = true;
  });
  const stack = [];
  toks.forEach((t, i) => {
    if (t.k === OPEN) stack.push(i);
    else if (t.k === CLOSE && stack.length) {
      const o = stack.pop();
      // From the doc's own character after it, not a backslash of ours before that: a mark written
      // double there (__a_#__\xref:) closes on no _ of its words.
      const n = BEFORE.test(last(toks[o - 1])) || AFTER.test(toks[i + 1]?.esc ? toks[i + 1].ch : first(toks[i + 1])) ? 2 : 1;
      toks[o].n = n;
      t.n = n;
    }
  });
  const parts = [];
  // Whether the last token written was a pair as references: the ; they end in is no word to a reader.
  let refs = false;
  // How many marks written with each character are open here: a doc's own one of them just before a
  // backslash of ours (escSplitMacros' or esc's: _snake_\\link:x[y]_, _snake_\\{x}_) could close one,
  // as import reads a mark's closer before any non-word, so it is a reference there.
  const opened = {};
  const shut = (ch, k) => (toks[k]?.esc === true || (toks[k]?.k === '' && toks[k].ch === '\\')) && (opened[ch] ?? 0) > 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.k === OPEN) opened[MARK[t.key][0]] = (opened[MARK[t.key][0]] ?? 0) + 1;
    else if (t.k === CLOSE) opened[MARK[t.key][0]] = (opened[MARK[t.key][0]] ?? 1) - 1;
    const afterRefs = refs;
    refs = false;
    // The doc's own backslash as a reference where import would drop it, else as is: C:\Users stays.
    if (t.esc) parts.push('\\');
    if (t.ref) {
      parts.push('&#92;');
      refs = true;
    } else if (t.k === LIT) parts.push(t.s);
    else if (t.k === OPEN) parts.push(`${MARK[t.key][1] ? `[.${MARK[t.key][1]}]` : ''}${MARK[t.key][0].repeat(t.n ?? 1)}`);
    else if (t.k === CLOSE) parts.push(MARK[t.key][0].repeat(t.n ?? 1));
    else if (!USER.includes(t.ch)) parts.push(t.ch);
    else {
      const ch = t.ch;
      const next = first(toks[i + 1]);
      if (next === '' || /\s/.test(next)) parts.push(ch);
      else if (shut(ch, i + 1)) parts.push(`&#${ch.codePointAt(0)};`);
      else if (toks[i + 1].k === '' && next === ch) {
        // A pair of the doc's own, both written here: as two character references when a pair or a
        // single mark could close after it. A backslash keeps neither: \** opens *…* at its second *,
        // and Asciidoctor reads the pair it lets through again as a single mark.
        const ref = `&#${ch.codePointAt(0)};`;
        refs = Math.max(pairAt[ch] ?? -1, closeAt[ch] ?? -1) > i + 1 || closes(toks[i + 2], ch) || shut(ch, i + 2);
        parts.push(refs ? ref + ref : ch + ch);
        i++;
      } else if (closes(toks[i + 1], ch)) {
        // The doc's own * _ or # last in a mark written with it: a character reference, as *&#42;* and
        // *a&#42;*, since *** or *a** reads as a mark that closes on this one, or on none.
        parts.push(`&#${ch.codePointAt(0)};`);
      } else if (ch === '^' || ch === '~') {
        // ^x^ and ~x~ need no word edge, only no space between.
        let j = i + 1;
        while (j < toks.length && !/\s/.test(first(toks[j])) && !has(toks[j], ch)) j++;
        parts.push(j < toks.length && has(toks[j], ch) ? `\\${ch}` : ch);
      } else parts.push((afterRefs || !BEFORE.test(last(toks[i - 1]))) && (closeAt[ch] ?? -1) > i + 1 ? `\\${ch}` : ch);
    }
  }
  return parts.join('');
}

/** Words between a mark pair, unless the mark is on already: the run's own edge spaces go outside it. */
function wrap(key, s, on = '') {
  if (on.includes(key)) return s;
  const [lead] = /^\s*/.exec(s);
  const core = s.slice(lead.length).trimEnd();
  return core === '' ? s : `${lead}${OPEN}${key}${core}${CLOSE}${key}${s.slice(lead.length + core.length)}`;
}

// Inline code as `+code+`'s literal form: ++code++, or pass:c[code] when it holds a +. Asciidoctor's
// pass:c[…] cannot end in a backslash (its ] would read as escaped), so the code's last backslashes
// follow the macro, inside the backticks: `pass:c[a+]\`.
function codeSpan(t) {
  const v = str(t).replace(/[\u0001-\u0004]/g, '').replace(/\s+/g, ' ');
  if (v.trim() === '') return esc(v);
  if (!v.includes('+')) return `${OPEN}C${lit(`++${v}++`)}${CLOSE}C`;
  let end = v.length;
  while (v[end - 1] === '\\') end--;
  return `${OPEN}C${lit(`pass:c[${v.slice(0, end).replace(/\]/g, '\\]')}]${v.slice(end)}`)}${CLOSE}C`;
}

// A line AsciiDoc would read as a block opens with {empty}; one ending in " +" (a line break) ends in &#43;.
const START =
  /^(?:=+(?:[ \t]|$)|#{1,6}[ \t]|[*-]+(?:[ \t]|$)|\.+(?:[ \t]|$)|\.[^.\s]|\d+[.)](?:[ \t]|$)|[a-zA-Z][.)][ \t]|[ivxlcdmIVXLCDM]+\)[ \t]|<(?:\d+|\.)>[ \t]|>(?:[ \t]|$)|\[.*\]$|'{3,}$|<{3}$|\/\/|:!?\w[\w-]*!?:|(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION):[ \t]|_{4,}$|\+{4,}$|\+$|[|,:!]={3,}|`{3}|[\w-]+::\S*\[)/;
const guard = (l) => (START.test(l) ? `{empty}${l}` : l).replace(/ \+$/, ' &#43;');
// A paragraph's lines, each guarded at its start, parted by AsciiDoc's " +" line break.
const para = (raw) => finish(raw).split('\n').map((l) => guard(l.trim())).filter((l) => l !== '').join(' +\n');
const flat = (raw) => raw.replace(/\s+/g, ' ').trim();
// A block title line: .Words, {empty} first when they open with a dot. `decoded` as finish takes it.
const blockTitle = (s, decoded = true) => {
  const t = finish(esc(oneLine(s), decoded), decoded);
  return t === '' ? '' : `.${/^\./.test(t) ? '{empty}' : ''}${t}`;
};
/** A value in an attribute list, in double quotes when a comma, quote or = would split it. */
function attrValue(s) {
  const v = str(s).replace(/\{(?=[\w-]+\})/g, '\\{').replace(/\]/g, '\\]');
  return /^['"\s]|[,="]|\s$/.test(s) ? `"${v.replace(/"/g, '\\"')}"` : v;
}
// An address as a macro target: a space, bracket or brace in it encoded, as encodeURI does.
const target = (url) => url.replace(/[\u0001-\u0004]/g, '').replace(/[\s[\]{}]/g, (ch) => encodeURIComponent(ch));

/* ── links ── */

const ID = /^[A-Za-z_:][\w:.-]*$/;
function link(href, words, linked) {
  const url = safeUrl(href);
  if (url === null || linked) return words;
  const id = url.startsWith('#') ? url.slice(1) : '';
  // In the doc: <<id,words>>, or xref:#id[words] when the id or the words would break it.
  if (ID.test(id) && !words.includes('>')) return words.trim() === '' ? lit(`<<${id}>>`) : `${lit(`<<${id},`)}${words}${lit('>>')}`;
  const name = url.startsWith('#') || /^[^:?#]*\.adoc(?:#|$)/.test(url) ? 'xref' : 'link';
  if (words.trim() === '') return lit(`${name}:${target(url)}[]`);
  let w = userMap(words, (s) => s.replace(/\]/g, '\\]'));
  // Words holding = are read as attributes unless quoted.
  if (visible(words).includes('=')) w = `${lit('"')}${userMap(w, (s) => s.replace(/"/g, '\\"'))}${lit('"')}`;
  return `${lit(`${name}:${target(url)}[`)}${w}${lit(']')}`;
}

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => str((isMap(m) && isMap(m.attrs) ? m.attrs[k] : undefined) ?? (isMap(m) ? m[k] : ''));
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

/**
 * Prose: a footnote marker [n] the doc's notes hold is a footnote:fn-n[text] macro in its place, and
 * footnote:fn-n[] where the same note's marker comes again, so a note is written once.
 */
const prose = (t, c) =>
  t
    .split(/(\[\d+\])/)
    .map((part, i) => {
      const n = i % 2 ? Number(part.slice(1, -1)) : 0;
      if (!(n >= 1 && c.notes[n - 1])) return esc(part);
      if (c.placed.has(n)) return lit(`footnote:fn-${n}[]`);
      c.placed.add(n);
      return `${lit(`footnote:fn-${n}[`)}${esc(c.notes[n - 1]).replace(/\]/g, '\\]')}${lit(']')}`;
    })
    .join('');

function leaf(n, c, linked, on) {
  let t = leafValue(n);
  const f = new Set();
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': f.add('*'); break;
      case 'italic': case 'em': f.add('_'); break;
      case 'underline': f.add('U'); break;
      case 'strike': case 's': case 'strikethrough': f.add('S'); break;
      case 'code': f.add('code'); break;
      case 'link': if (i === firstLink && !linked) url = markAttr(m, 'href'); break;
      case 'wikilink': t = markAttr(m, 'alias') || t; break;
      case 'blockref': t = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': t = `#${markAttr(m, 'name')}`; break;
      case 'valueref': t = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = f.has('code') ? codeSpan(t) : prose(t, c);
  for (const key of ['S', 'U', '_', '*']) if (f.has(key)) out = wrap(key, out, on);
  return url === undefined ? out : link(url, out, linked);
}

/** Inline content with placeholders, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. `on`: the marks around it. */
function inline(nodes, c, depth = 0, linked = false, on = '') {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return prose(str(nodes), c);
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => inline(n, c, depth + 1, linked, on)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (inLink = linked, key = '') => inline(asList(n.children), c, depth + 1, inLink, on + key);
  const marked = (key) => wrap(key, kids(linked, key), on);
  switch (str(n.type)) {
    case 'text': return leaf(n, c, linked, on);
    case 'strong': case 'bold': return marked('*');
    case 'em': case 'italic': return marked('_');
    case 'underline': return marked('U');
    case 'strike': case 's': case 'strikethrough': return marked('S');
    case 'code': return codeSpan(codeValue(n));
    case 'link': return link(str(n.href), kids(true), linked);
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
      const run = unknownRun(n);
      return run ? inline(run, c, depth + 1, linked, on) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

/** `inner` between delimiter lines of `ch`, four long or longer than any line of its own. */
function delimited(ch, inner, head = []) {
  const lines = new Set(inner.split('\n').map((l) => l.trimEnd()));
  let n = 4;
  while (lines.has(ch.repeat(n))) n++;
  return join([...head, ch.repeat(n), inner, ch.repeat(n)], '\n');
}

const levelOf = (b, fixed) => {
  const n = fixed ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
};

// == to ======, the level under the doc's = title, an id as [[id]] on the line before. Inside a
// list or a block AsciiDoc has no section: the words in bold.
function heading(b, c, fixed) {
  const raw = flat(inline(body(b), c));
  if (raw === '') return '';
  if (c.nested) return para(wrap('*', raw));
  let t = finish(raw);
  // Closing = signs would be read as the title's own.
  if (/\s=+$/.test(t)) t += '{empty}';
  const id = oneLine(nonblank(b.id));
  return `${ID.test(id) ? `[[${id}]]\n` : ''}${'='.repeat(Math.min(levelOf(b, fixed) + 1, 6))} ${t}`;
}

// * or . by level (five at most, as AsciiDoc has), [x] and [ ] boxes, a start other than 1 as [start=N]
// on the outer list; a nested list under its item, another block joined to it with a + line.
function list(b, c, ordered = b.ordered === true) {
  const items = asList(b.items);
  if (!items.length) return '';
  const task = b.task === true;
  const ord = ordered && !task;
  const mark = (ord ? '.' : '*').repeat(Math.min(c.level + 1, 5));
  const start = ord && c.level === 0 && Number.isSafeInteger(b.start) && b.start >= 0 && b.start !== 1 ? `[start=${b.start}]\n` : '';
  const inner = { ...c, depth: c.depth + 1, nested: true, level: c.level + 1 };
  const lines = items.map((it) => {
    const box = task ? (isMap(it) && it.checked === true ? '[x] ' : '[ ] ') : '';
    const words = finish(flat(inline(itemContent(it), c)));
    const lead = `${mark} ${box}${!task && /^\[[ xX*]\]/.test(words) ? '{empty}' : ''}${words || (box ? '' : '{empty}')}`.trimEnd();
    const kids = listChildren(it).map((k) => {
      const out = block(k, inner);
      if (out === '' || LIST_LINE.test(out)) return out;
      return `+\n${out.includes('\n\n') && !/^--$/m.test(out) ? `--\n${out}\n--` : out}`;
    });
    return join([lead, ...kids], '\n');
  });
  return `${start}${lines.join('\n')}`;
}

// AsciiDoc's admonitions; another tone takes the nearest.
const KINDS = { note: 'NOTE', info: 'NOTE', tip: 'TIP', success: 'TIP', hint: 'TIP', warning: 'WARNING', warn: 'WARNING', important: 'IMPORTANT', caution: 'CAUTION', danger: 'CAUTION', loss: 'CAUTION', error: 'CAUTION' };
// NOTE: words; a [NOTE] ==== block when the callout has a title or a body (or nothing at all).
function callout(b, c) {
  const tone = str(b.tone).trim().toLowerCase();
  const kind = Object.hasOwn(KINDS, tone) ? KINDS[tone] : 'NOTE';
  const title = blockTitle(nonblank(b.title));
  const content = para(inline(body(b), c));
  const inner = blocks(isMap(b.slots) ? asList(b.slots.body) : [], c);
  if (!title && !inner && content !== '') return `${kind}: ${content}`;
  return delimited('=', join([content, inner]), [title, `[${kind}]`]);
}

/** `s` without its last newlines, cut in one pass from the end: /\n+$/ tried each newline of a run as a start. */
function trimNewlines(s) {
  let end = s.length;
  while (end > 0 && s[end - 1] === '\n') end--;
  return s.slice(0, end);
}

// [source,lang] over ----, the delimiter longer than any line of dashes the source holds.
function code(source, lang) {
  const src = trimNewlines(str(source));
  if (src.trim() === '') return '';
  const l = str(lang).trim().split(/\s+/)[0].replace(/[^\w+#.-]/g, '');
  return delimited('-', src, [l && `[source,${l}]`]);
}

// [stem] ++++ displayed, stem:[…] inline; :stem: latexmath in the header says the TeX is LaTeX.
function math(tex, display, c) {
  const t = str(tex).trim();
  if (t === '') return '';
  c.flags.stem = true;
  return display ? delimited('+', t, ['[stem]']) : `stem:[${t.replace(/\]/g, '\\]')}]`;
}

// image::src[alt,width,height] with .Caption; an unsafe address is its words only.
function image(b, caption = '') {
  const url = safeImageUrl(b.src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return para(esc(join([alt, cap], '\n')));
  const attrs = [alt && attrValue(alt), ...['width', 'height'].map((k) => (/^\d+$/.test(str(b[k]).trim()) && Number(str(b[k])) > 0 ? str(b[k]).trim() : ''))];
  while (attrs.length && attrs.at(-1) === '') attrs.pop();
  return join([blockTitle(cap, false), `image::${target(url)}[${attrs.join(',')}]`], '\n');
}

// |=== with [cols] carrying each column's align and options="header" for a head row; a | in a cell is \|.
const ALIGN = { left: '<', center: '^', right: '>' };
// What Asciidoctor would read as the next cell's spec at a cell's end (" a", " 2+", " ^"): {empty} after it.
const SPEC = /\s((?:\d+(?:\.\d*)?[*+])?(?:[<^>](?:\.[<^>]?)?|(?:[<^>]?\.)?[<^>])?[a-z]?)$/;
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b, c);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const cols = Array.from({ length: n }, (_, j) => {
    const own = [head[j], ...cells.map((r) => r[j])].map((x) => (isMap(x) && Object.hasOwn(ALIGN, str(x.align)) ? ALIGN[str(x.align)] : '')).find(Boolean);
    return `${own ?? ''}1`;
  });
  const cell = (x) => {
    const t = finish(flat(inline(cellContent(x ?? ''), c))).replace(/\|/g, '\\|');
    return `|${t}${SPEC.exec(t)?.[1] ? '{empty}' : ''}`;
  };
  const row = (r) => Array.from({ length: n }, (_, j) => cell(r[j])).join(' ');
  return join([`[cols="${cols.join(',')}"${head.length ? ',options="header"' : ''}]`, '|===', head.length ? row(head) : '', ...cells.map(row), '|==='], '\n');
}

// The doc's notes are footnote:[…] macros at their markers; a note no marker placed, and another
// footnote block's notes, are shown in place as [n] words.
function footnote(b, c) {
  const own = asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
  return join(own.map((t, i) => (t === '' || (b === c.notesBlock && c.placed.has(i + 1)) ? '' : para(esc(`[${i + 1}] ${t}`)))));
}

function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b), c));
  return t === '' && !cite ? '' : delimited('_', t, [cite ? `[quote,${attrValue(oneLine(cite))}]` : '']);
}

// Another block: its plain text as paragraphs, each equation in it kept as stem:[…].
const fallback = (b, c) => heldText(b, (t) => join(t.split(/\n[ \t]*\n\s*/).map((p) => para(esc(p.trim())))), (tex) => math(tex, false, c));
const bold = (s) => (nonblank(s) ? para(wrap('*', esc(oneLine(str(s))))) : '');

const HANDLERS = {
  heading: (b, c) => heading(b, c),
  h1: (b, c) => heading(b, c, 1),
  h2: (b, c) => heading(b, c, 2),
  h3: (b, c) => heading(b, c, 3),
  paragraph: (b, c) => para(inline(body(b), c)),
  ingress: (b, c) => para(inline(body(b), c)),
  eyebrow: (b, c) => para(inline(body(b), c)),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(codeSource({ type: 'code', value: itemOf(t, 'code-tabs.tabs[]', 'value') }), t.language || t.lang)]))),
  diff: (b) => join([para(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  // A diagram's Mermaid source as written, in the [mermaid] literal block Asciidoctor Diagram draws, then its caption.
  diagram: (b) => join([str(b.source).trim() === '' ? '' : delimited('.', trimNewlines(str(b.source)), ['[mermaid]']), para(esc(oneLine(str(b.caption))))]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), para(esc(str(b.footer)))]),
  equation: (b, c) => math(b.tex, b.display === true, c),
  // A collapsible block, its summary the title, shown unfolded when it is open.
  expandable: (b, c) => delimited('=', blocks(asList(fieldOf(b, 'blocks')), c), [blockTitle(nonblank(b.summary)), b.open === true ? '[%collapsible%open]' : '[%collapsible]']),
  // Each tab its label in bold over its blocks: at the top a heading in a tab stays a section.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), c.nested ? blocks(asList(t.blocks), c) : joined(asList(t.blocks), { ...c, depth: c.depth + 1 })]))),
  image: (b) => image(b),
  figure: (b, c) => (isMap(b.child) && b.child.type === 'image' ? image(b.child, str(b.caption)) : join([isMap(b.child) ? blocks([b.child], c) : '', para(wrap('_', esc(oneLine(str(b.caption)))))])),
  table,
  footnote,
  divider: () => "'''",
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).trim();
  } catch {
    return '';
  }
}

const LIST_LINE = /^(?:\[start=\d+\]\n)?[*.]+ /;
/** Blocks parted by blank lines; a //- line between two lists, which AsciiDoc would read as one. */
function joined(list, c) {
  const out = [];
  let after = false;
  for (const b of asList(list)) {
    const s = block(b, c);
    if (s === '') continue;
    const isList = isMap(b) && LIST_TYPES.includes(str(b.type)) && LIST_LINE.test(s);
    if (isList && after) out.push('//-');
    out.push(s);
    after = isList;
  }
  return out.join('\n\n');
}

/** Blocks one level below the context's, inside a block: a list there starts again at one marker. */
const blocks = (list, c) => joined(list, { ...c, depth: c.depth + 1, nested: true, level: 0 });

// A meta value as one line: a string, or a list of strings or of { name }.
const metaText = (v) => oneLine(Array.isArray(v) ? v.map((x) => (isMap(x) ? str(x.name) : str(x))).filter(Boolean).join(', ') : isMap(v) ? str(v.name) : str(v));

// Asciidoctor reads include::, ifdef::, ifndef::, ifeval:: and endif:: lines before any block, so
// inside ---- and ++++ too, as its IncludeDirectiveRx and ConditionalDirectiveRx match them once
// a line's end space is cut (Ruby's rstrip). A backslash first escapes one; Asciidoctor drops it.
// Ruby's classes written out: . is [^\n], \s is [ \t\n\v\f\r] only (no U+00A0), so a \r or U+2028
// inside the line is matched as Ruby matches it, and a line Ruby would not match keeps no backslash.
// After ifdef:: and the rest the first [ is the one that counts, as a later one only leaves less to
// match: [^${RS}[]* stops there, where [^${RS}]* tried each [ of a run (ifdef::[[[[…) to the line's end.
const RS = ' \\t\\n\\v\\f\\r';
const DIRECTIVE = new RegExp(`^(?:include::[^${RS}[](?:[^[]*[^${RS}[])?|(?:ifdef|ifndef|ifeval|endif)::[^${RS}[]*)\\[[^\\n]*\\]$`);
// Ruby's rstrip, in one pass from the end: /[ \t\r\v\f\0]+$/ tried each space of a run as a start.
const RSTRIP = ' \t\r\v\f\0';
function rstrip(l) {
  let end = l.length;
  while (end > 0 && RSTRIP.includes(l[end - 1])) end--;
  return l.slice(0, end);
}
const directive = (l) => (DIRECTIVE.test(rstrip(l)) ? `\\${l}` : l);

/**
 * The document as AsciiDoc: the = title, then :lang:, :author: and :revdate: from the doc's meta
 * (and :stem: latexmath when it holds an equation), then the blocks.
 */
export function toAsciiDoc(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const notes = notesBlock ? asList(notesBlock.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : '')) : [];
  const c = { depth: 0, nested: false, level: 0, notes, notesBlock, placed: new Set(), flags: { stem: false } };
  const text = joined(all, c);
  const title = isMap(doc) ? oneLine(nonblank(doc.title)) : '';
  const entry = (k, v) => (v === '' ? '' : `:${k}: ${v.replace(/\{(?=[\w-]+\})/g, '\\{')}`);
  const head = join([
    title && `= ${finish(esc(title, false), false)}`,
    entry('lang', metaText(meta.lang).replace(/[^\w-]/g, '')),
    entry('author', metaText(meta.author)),
    entry('revdate', metaText(meta.date)),
    c.flags.stem ? ':stem: latexmath' : '',
  ], '\n');
  const out = join([head, text]);
  return out === '' ? '' : `${out.split('\n').map(directive).join('\n')}\n`;
}
