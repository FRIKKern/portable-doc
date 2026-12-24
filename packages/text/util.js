// SPDX-License-Identifier: Apache-2.0
// Shared helpers: coercion, URL safety, Markdown escaping, and the list and
// table layouts both output modes use.

import { numberText } from './number-text.js';

// The writers stop at the format's own block depth, validate's.
export { MAX_DEPTH } from '@portable-doc/validate';
export const TOO_DEEP = 'Nested too deep to show';

export const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const asList = (v) => (Array.isArray(v) ? v : []);

/** An inline node's children as a list: the schema lets them be one string or one node too. */
export const kidsOf = (n) => (typeof n.children === 'string' || isMap(n.children) ? [n.children] : asList(n.children));

/** A string as is, a finite number as every one of its digits (React's str), anything else as ''.
 * A writer that rounds a figure on purpose (stat, chart) calls fmtNum itself; a heatmap, heatNum. */
export function str(v) {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return numberText(v);
  return '';
}

export const nonblank = (v) => str(v).trim();

/** Digits for a number: whole numbers in full, others to six significant digits but never fewer
 * than their whole digits, so 1234567.5 is not written 1234570. */
export function fmtNum(v) {
  if (Number.isInteger(v)) return numberText(v);
  const whole = Number.isFinite(v) ? numberText(Math.trunc(Math.abs(v)), 'whole').length : 0;
  return numberText(v, { significant: Math.max(6, whole) });
}

export const capitalize = (s) => (s === '' ? s : s.charAt(0).toUpperCase() + s.slice(1));

/* ── URL safety: the renderer's allowlist (packages/react/src/inline.tsx safeUrl) ── */

const ALLOWED_SCHEME = /^(?:https?|mailto|tel):/i;
const IN_DOC = /^(#|\?|\.\/|\.\.\/)/;

/** The longest link title kept on import (UTF-16 code units). */
export const LINK_TITLE_LIMIT = 300;

/** Normalize a link's title attribute: collapse white space, trim, and cap at LINK_TITLE_LIMIT
 * without splitting a surrogate pair or leaving a trailing space. */
export function linkTitle(raw) {
  const s = str(raw).replace(/\s+/g, ' ').trim();
  if (s.length <= LINK_TITLE_LIMIT) return s;
  const hi = s.charCodeAt(LINK_TITLE_LIMIT - 1);
  const lo = s.charCodeAt(LINK_TITLE_LIMIT);
  const end = hi >= 0xd800 && hi <= 0xdbff && lo >= 0xdc00 && lo <= 0xdfff ? LINK_TITLE_LIMIT - 1 : LINK_TITLE_LIMIT;
  return s.slice(0, end).trimEnd();
}

/** The cleaned URL when its scheme is allowed, else null (emit the text only).
 * Allowed: http(s), mailto, tel, root-relative `/x` (not `//host`), and in-doc
 * `#`, `?`, `./`, `../` forms. */
export function safeUrl(href) {
  if (typeof href !== 'string') return null;
  const t = href.replace(/[\t\n\r]/g, '').replace(/^[\x00-\x20]+/, '');
  if (t === '') return null;
  if (t.startsWith('/')) return /^\/[/\\]/.test(t) ? null : t;
  return ALLOWED_SCHEME.test(t) || IN_DOC.test(t) ? t : null;
}

/** Whether `src` is a path with no scheme ('my pic.png', 'img/a.png'), read beside the page or
 * the file: no control character, no scheme (javascript:, data:, C:), and not opening with / \ . ? #,
 * so never //host. The React renderer's image emitters hold the same rule (safeMediaSrc). */
export const barePath = (src) => src !== '' && !/[\x00-\x1f\x7f]/.test(src) && !/^[/\\.?#]/.test(src) && !/^[a-z][a-z0-9+.-]*:/i.test(src);

/** An image's address as every text writer keeps it: a safe one (safeUrl), or a path with no
 * scheme (barePath); null for a blank one, javascript:, data: (an svg too) and //host. */
export function safeImageUrl(src) {
  const t = str(src).trim();
  return safeUrl(t) ?? (barePath(t) ? t : null);
}

/** A relative address (`./`, `../`, `/`, `?`, or a path with no scheme) made full against
 * `base`, as new URL gives it; a `#` anchor stays in the doc, and a full address or no base
 * leaves it as written. */
export function fullUrl(url, base) {
  if (!base || !(/^(?:\.\.?\/|\/|\?)/.test(url) || barePath(url))) return url;
  try {
    return new URL(url, base).href;
  } catch {
    return url;
  }
}

/** Fields that hold an address, wherever they sit: a link's or action's `href`, a media
 * `src` (image, video, captions, card media), a video `poster`, and `url`. A fence with an
 * unsafe value in one stays code. address-fields.test.mjs renders every string field of
 * the fence types with a URL in it, and each field that comes out as an address must be
 * here or on LINKED_BY_RULE. */
export const ADDRESS_KEYS = Object.freeze(['href', 'src', 'poster', 'url']);

/** Fields a renderer links under its own rule, which only ever links a safe address, so a
 * fence needs no check on them. Each is keyed by block type and path (`[]` for an array
 * item), so a field of the same name elsewhere, such as a diagram's Mermaid `source`, is not
 * under it. Each rule is data: a value may be linked only when it starts with `prefix`, after
 * trimming when `trimmed`. address-fields.test.mjs holds the renderers to it. `source` (and
 * `sourceDefault`, the source of items without one) is a ref, not an address: on ADDRESS_KEYS
 * its commit:, paper: and task: refs would turn the fence into code. */
const HTTPS_REF = Object.freeze({ prefix: 'https://', trimmed: true });
export const LINKED_BY_RULE = Object.freeze({
  'stat.source': HTTPS_REF,
  'stats.items[].source': HTTPS_REF,
  'stats.sourceDefault': HTTPS_REF,
});

const HEX = '0123456789ABCDEF';
/** A character code in upper-case hex, at least two digits: a loop over its nibbles, not a number written as text. */
function hexOf(code) {
  let out = '';
  do {
    out = HEX[code & 15] + out;
    code >>= 4;
  } while (code);
  return out.padStart(2, '0');
}

/** A URL as a Markdown link destination: spaces, brackets and controls
 * encoded (non-ASCII whitespace as its UTF-8 bytes, so U+3000 is
 * `%E3%80%80`, not `%3000`); `&` and `\` backslash-escaped, so a parser
 * decodes no entity (`/&#47;host` must stay a path, not become `//host`). */
export const mdUrl = (url) =>
  url
    .replace(/[\s()<>\x00-\x1f\x7f]/g, (c) => (c > '\x7f' ? encodeURIComponent(c) : '%' + hexOf(c.charCodeAt(0))))
    .replace(/[&\\]/g, '\\$&');

/** The largest of a list of numbers, or `floor`. A loop, so a long list
 * cannot overflow the call stack the way Math.max(...list) does. */
export function maxOf(list, floor = -Infinity) {
  let m = floor;
  for (const v of list) if (v > m) m = v;
  return m;
}

/* ── Markdown escaping ── */

/** Escape characters that start inline markup anywhere in a line, including the opening
 * angle of an email autolink. An underscore inside a word cannot start emphasis, so it
 * stays bare. A `//`
 * before a letter or digit, and not after one (nor after `_`, `:` or `/`), is
 * written `/\/`: a reader that links bare URLs would link it as an address. */
export function escInline(s) {
  const word = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
  return s.replace(/[\\`*[\]~_&]|<(?=[A-Za-z/!?]|[^<>\s@]+@[^<>\s@]+>)|\/(?=\/)/g, (c, i) => {
    if (c === '/') return word(s[i + 2]) && !word(s[i - 1]) && !/[_:/]/.test(s[i - 1] ?? '') ? '/\\' : c;
    if (c === '_') return word(s[i - 1]) && word(s[i + 1]) ? c : '\\_';
    if (c === '&') return /^&#?[A-Za-z0-9]+;/.test(s.slice(i, i + 34)) ? '\\&' : c;
    return '\\' + c;
  });
}

/** Whether `name` is a tag's name as import reads #name: letters, digits, _, - and / (nesting, not last), one of them no digit. */
export const isTagName = (name) => /^[\p{L}\p{N}_-][\p{L}\p{N}_\-/]*$/u.test(name) && !name.endsWith('/') && /[\p{L}_-]/u.test(name);

/** Escape what would start a block at the head of a line: headings, quotes,
 * list markers, setext underlines, admonitions and content tabs. Leading spaces go (they could open code). */
export function escLineStart(line) {
  const l = line.replace(/^\s+/, '');
  if (/^[=-]+\s*$/.test(l)) return '\\' + l;
  // A GFM table delimiter row. The closing pipe takes the spaces after it: `\s*(?:\|\s*)?$` reads the same rows
  // as `\s*\|?\s*$`, whose two free \s* split a space run every way, a square on `|-` and spaces with no end.
  if (/\|/.test(l) && /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*(?:\|\s*)?$/.test(l)) return '\\' + l;
  if (/^(?:#{1,6}(?:[ \t]|$)|>)/.test(l)) return '\\' + l; // #name with no space is no heading: a tag
  if (/^[-+](\s|$)/.test(l)) return '\\' + l;
  // An MkDocs admonition (!!! ??? ???+) or content tab (=== "), or a Docusaurus :::type (admonition-import.js).
  if (/^(?:(?:!!!|\?\?\?\+?)[ \t]+[A-Za-z]|===[+!]?[ \t]+"|:{3,}[ \t]*[A-Za-z])/.test(l)) return '\\' + l;
  return l.replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2');
}

/** A fenced code block whose fence (` or ~) is longer than any run of its character inside. */
export function fence(source, lang = '', char = '`') {
  const longest = maxOf((source.match(char === '~' ? /~+/g : /`+/g) ?? []).map((r) => r.length), 0);
  const f = char.repeat(Math.max(3, longest + 1));
  const info = str(lang).trim().split(/\s/)[0].replace(/[^\w+#.-]/g, '');
  // The trailing newlines go: a loop, as an unanchored /\n+$/ rescans a run from each of its newlines.
  let end = source.length;
  while (end > 0 && source[end - 1] === '\n') end--;
  const body = source.slice(0, end);
  return body === '' ? `${f}${info}\n${f}` : `${f}${info}\n${body}\n${f}`;
}

/** An inline code span that survives backticks in its content. */
export function codeSpan(source) {
  const s = source.replace(/\r\n|\r|\n/g, ' ');
  const longest = maxOf((s.match(/`+/g) ?? []).map((r) => r.length), 0);
  const f = '`'.repeat(longest + 1);
  const pad = s.startsWith('`') || s.endsWith('`') ? ' ' : '';
  return `${f}${pad}${s}${pad}${f}`;
}

/* ── layout ── */

export const indent = (s, n) => s.split('\n').map((l) => (l === '' ? l : ' '.repeat(n) + l)).join('\n');

/** Markdown blockquote: every line behind `> `. */
export const quote = (s) => s.split('\n').map((l) => (l === '' ? '>' : '> ' + l)).join('\n');

/** Non-empty parts, an array, joined as separate paragraphs: no spread, so any count of parts works. */
export const parasOf = (parts) => parts.filter((p) => typeof p === 'string' && p.trim() !== '').join('\n\n');
/** parasOf with its parts as arguments, for a few fixed parts. */
export const paras = (...parts) => parasOf(parts);

// CommonMark allows one to nine digits. Only the first marker sets the list's start.
export const MAX_MD_MARKER = 999_999_999;
const listNumber = (n, md) => md ? Math.min(n, MAX_MD_MARKER) : n;

/**
 * A list. Each item is { head, checked?, body?, loose? }: `head` is the item's
 * first paragraph, `body` what nests under it (indented to the item's content
 * column), `loose` puts a blank line before the body.
 */
export function listOut(items, { ordered = false, start = 1, task = false, wrap = 0, md = false, bullet = '-', one = false } = {}) {
  return items
    .map((item, i) => {
      // `bullet` and `one` (each item numbered as the first): toMarkdown's style.
      const marker = ordered ? `${listNumber(one ? start : start + i, md)}.` : bullet;
      const width = marker.length + 1;
      const box = task ? (item.checked ? '[x] ' : '[ ] ') : '';
      // With `wrap`, the head wraps so its first line, behind marker and box, fits; the rest hang under it.
      const head = wrap ? wrapText(item.head ?? '', wrap - width - box.length, md) : item.head ?? '';
      const [first = '', ...rest] = head.split('\n');
      let out = `${marker} ${box}${first}`.trimEnd();
      if (rest.length) out += '\n' + indent(rest.join('\n'), width);
      if (item.body && item.body.trim() !== '') out += (item.loose ? '\n\n' : '\n') + indent(item.body, width);
      return out;
    })
    .join('\n');
}

// A column's width in terminal cells, counted per user-perceived character, so
// a combining accent or an emoji sequence is one character. A character takes
// two cells when its first code point is East Asian Wide or Fullwidth (Hangul,
// CJK, kana, fullwidth forms) or an emoji shown as a picture.
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const WIDE = [
  [0x1100, 0x115f], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff],
  [0xa000, 0xa4cf], [0xa960, 0xa97f], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f], [0xff00, 0xff60], [0xffe0, 0xffe6], [0x20000, 0x2fffd], [0x30000, 0x3fffd],
];
const EMOJI = /^\p{Emoji_Presentation}/u;
const cells = (g) => {
  const cp = g.codePointAt(0);
  return WIDE.some(([lo, hi]) => cp >= lo && cp <= hi) || EMOJI.test(g) || g.includes('\ufe0f') ? 2 : 1;
};
// Printable ASCII: each character is one cell, with nothing to segment.
const ASCII = /^[ -~]*$/;
const width = (s) => {
  if (ASCII.test(s)) return s.length;
  let n = 0;
  for (const { segment } of graphemes.segment(s)) n += cells(segment);
  return n;
};
/** A string's width in terminal cells: a wide (CJK, Hangul, kana) character or an emoji counts two. */
export const cellWidth = width;

/** The width a list's items indent their bodies by: its widest marker and a space. */
export const listIndent = (count, { ordered = false, start = 1, md = false } = {}) =>
  ordered ? Math.max(`${start}.`.length, `${listNumber(start + Math.max(count - 1, 0), md)}.`.length) + 1 : 2;

/** A word that would open a block at the start of a Markdown line: a heading, quote, list
 * marker, setext underline or code fence. */
const opensBlock = (w) => escLineStart(w) !== w || /^(?:`{3,}|~{3,})/.test(w);

/**
 * A Markdown line as wrapText's parts, words at even indices and space runs at odd: a space inside
 * a link's text (`[…]`, unescaped brackets) or a code span is part of its word, and a word that
 * would open a block at a line's start is joined to the word before it, so no break goes there.
 */
function mdParts(line) {
  const parts = [];
  let word = '';
  let depth = 0;
  const push = (w) => {
    if (w === '' || parts.length === 0 || !opensBlock(w)) return parts.push(w);
    const space = parts.pop();
    parts[parts.length - 1] += space + w;
  };
  // The line's backtick runs, read once: each run's start and end, and for each length the runs of it in order
  // with a cursor. A code span closes at the next run of its opener's length; as the openers only move forward,
  // each cursor does too, so no run is read again from each opener (an opener with no closer read to the end).
  const starts = [];
  const ends = [];
  const byLength = new Map();
  for (let i = line.indexOf('`'); i !== -1; i = line.indexOf('`', i)) {
    const start = i;
    while (line[i] === '`') i++;
    let same = byLength.get(i - start);
    if (!same) byLength.set(i - start, (same = { runs: [], next: 0 }));
    same.runs.push(starts.length);
    starts.push(start);
    ends.push(i);
  }
  let run = 0;
  for (let i = 0; i < line.length; ) {
    const c = line[i];
    let take = 1;
    if (c === '\\') take = 2;
    else if (c === '`') {
      // The run this backtick is in (an escaped one before it leaves the rest of the run), and its length from here.
      while (ends[run] <= i) run++;
      const length = ends[run] - i;
      const same = byLength.get(length);
      while (same && same.next < same.runs.length && same.runs[same.next] <= run) same.next++;
      const close = same && same.next < same.runs.length ? same.runs[same.next] : -1;
      take = close === -1 ? length : starts[close] + length - i;
    } else if (c === '[') depth++;
    else if (c === ']' && depth) depth--;
    else if (c === ' ' && depth === 0) {
      let j = i;
      while (line[j] === ' ') j++;
      push(word);
      parts.push(line.slice(i, j));
      word = '';
      i = j;
      continue;
    }
    word += line.slice(i, i + take);
    i += take;
  }
  push(word);
  return parts;
}

/**
 * Each line of `text` broken at spaces into lines of at most `max` terminal cells. A word
 * longer than that (a URL) stays whole on its own line; the spaces at a break go. With `md`
 * the line is Markdown: it never breaks inside a link's text or a code span, nor before a
 * word that would open a block (mdParts), and a line whose breaks would still open one (a
 * table's delimiter row) stays whole.
 */
export function wrapText(text, max, md = false) {
  const limit = Math.max(max, 1);
  return text
    .split('\n')
    .map((line) => {
      if (width(line) <= limit) return line;
      const parts = md ? mdParts(line) : line.split(/( +)/); // words at even indices, the space runs between at odd
      const out = [];
      let cur = parts[0];
      let n = width(cur);
      // Whether `cur` is all white space, kept as parts join it: cur.trim() on each word read a blank line's whole
      // start again, a square on a line of tabs between spaces. The joining space runs are blank.
      let blank = cur.trim() === '';
      for (let i = 2; i < parts.length; i += 2) {
        const w = width(parts[i]);
        if (!blank && n + parts[i - 1].length + w > limit) {
          out.push(cur);
          cur = parts[i];
          n = w;
          blank = cur.trim() === '';
        } else {
          cur += parts[i - 1] + parts[i];
          n += parts[i - 1].length + w;
          blank = blank && parts[i].trim() === '';
        }
      }
      out.push(cur);
      const lines = out.map((l) => l.trimEnd());
      if (md && lines.some((l, i) => i > 0 && opensBlock(l))) return line;
      return lines.join('\n');
    })
    .join('\n');
}

/**
 * A table. Markdown: a GFM table (pipes in cells escaped; an empty header row
 * when there is none). Plain text: space-aligned columns, a dashed rule under
 * the header. Cells are strings already rendered for the mode; a line break in
 * one is <br> in Markdown, which GFM shows as a break, and a space in plain text.
 * The columns at the indexes in `right` are right-aligned: `---:` in Markdown, padded on the left in text.
 */
export function tableOut(head, rows, md, right = []) {
  // A list of indexes becomes a set, so telling a column's alignment is one look-up, not a walk of `right` for
  // every cell; anything else answers with its own includes, as it always did (a string's, or a TypeError).
  const alignRight = Array.isArray(right) ? new Set(right) : null;
  const isRight = alignRight ? (i) => alignRight.has(i) : (i) => right.includes(i);
  const n = maxOf(rows.map((r) => r.length), head?.length ?? 0);
  if (n === 0) return '';
  // Each whitespace run with a line break in it becomes one break, as /\s*\n\s*/g did; matching every run whole
  // (\s+) keeps it linear, where that pattern rescanned a run with no break from each of its characters.
  const fill = (r, length = n) => Array.from({ length }, (_, i) => (r[i] ?? '').replace(/\s+/g, (s) => (s.includes('\n') ? (md ? '<br>' : ' ') : s)));
  if (md) {
    const h = head && head.length ? fill(head) : null;
    const body = rows.map((r) => fill(r));
    // Two or more spaces before a pipe become one, as / {2,}\|/g did; every space run is matched whole, so a long
    // run with no pipe after it is read once, not once from each of its spaces.
    const row = (r) => `| ${r.map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`.replace(/ +(\|?)/g, (s, bar) => (bar && s.length > 2 ? ' |' : s));
    const rule = Array.from({ length: n }, (_, i) => (isRight(i) ? '---:' : '---'));
    return [row(h ?? fill([])), `| ${rule.join(' | ')} |`, ...body.map(row)].join('\n');
  }
  // Text keeps only the cells a row has. A missing cell is blank, and a line's end is trimmed: every cell after
  // its last non-blank one, and that cell's padding unless it is right-aligned, would only be cut again. So a
  // short row under a wide one, or a short last cell under a long one, costs its own length, not the table's.
  const h = head && head.length ? fill(head, head.length) : null;
  const body = rows.map((r) => fill(r, r.length));
  // A `right` that cannot answer failed on main's first line, whatever its cells: here too.
  if (!alignRight) isRight(0);
  const all = h ? [h, ...body] : body;
  // Each cell's width is measured once, for its column's width and again for its padding; a missing cell is 0 wide.
  const cellWidths = all.map((r) => r.map(width));
  const widths = new Array(n).fill(0);
  for (const r of cellWidths) for (let i = 0; i < r.length; i++) if (r[i] > widths[i]) widths[i] = r[i];
  const line = (r, k) => {
    let last = r.length - 1;
    while (last >= 0 && r[last].trim() === '') last--;
    const parts = [];
    for (let i = 0; i <= last; i++) {
      const alignedRight = isRight(i);
      const pad = alignedRight || i < last ? ' '.repeat(widths[i] - cellWidths[k][i]) : '';
      parts.push(alignedRight ? pad + r[i] : r[i] + pad);
    }
    return parts.join('  ').trimEnd();
  };
  const lines = body.map((r, j) => line(r, h ? j + 1 : j));
  if (h) lines.unshift(line(h, 0), widths.map((w) => '-'.repeat(Math.max(w, 1))).join('  '));
  return lines.join('\n');
}

/* ── the status ladder (packages/react/src/status-vocab.gen.ts) ── */

export const STATUS_ROLES = [
  ['open', 'open', 'backlog — not ready yet'],
  ['ready', 'ready', 'unchecked — claim it now'],
  ['progress', 'in progress', 'being worked right now'],
  ['blocked', 'blocked', 'something is required first'],
  ['done', 'done', 'complete'],
  ['cancel', 'cancelled', 'abandoned or superseded'],
  ['considering', 'considering', 'a candidate being weighed'],
  ['researching', 'researching', 'under active investigation'],
];
export const STATUS_TO_ROLE = {
  open: 'open', ready: 'ready', in_progress: 'progress', blocked: 'blocked', done: 'done',
  closed: 'done', cancelled: 'cancel', considering: 'considering', researching: 'researching',
};
const ROLE_LABEL = Object.fromEntries(STATUS_ROLES.map(([role, label]) => [role, label]));

/** A stored status's ladder role: absent is `open`, unrecognized is `unknown`. */
export function roleOf(status) {
  const s = str(status);
  if (s === '') return 'open';
  return Object.hasOwn(STATUS_TO_ROLE, s) ? STATUS_TO_ROLE[s] : 'unknown';
}

/** A status as words: its role's label, or the stored word when unrecognized. */
export function statusText(status) {
  const role = roleOf(status);
  return role === 'unknown' ? str(status) : ROLE_LABEL[role];
}

export const roleLabel = (role) => ROLE_LABEL[role] ?? role;
