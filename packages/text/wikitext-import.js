// SPDX-License-Identifier: Apache-2.0
// fromWikitext: a MediaWiki page's wikitext (MediaWiki, Fandom, a wiki's export; .wiki, .mediawiki) as a doc.
// Read line by line, the common subset:
//   = Title = to ====== Six ======            headings, the level the = count; a lone = heading first the doc's title
//   ''i'' '''b''' '''''both''''' <code>       em, strong, both, code
//   <s>…</s> <u>…</u>                         strikethrough and underline, as toWikitext writes them
//   <b>…</b> <i>…</i>                         strong and em, as toWikitext writes a mark round another mark's quotes
//   [[Page]] [[Page|words]]s                  wikilinks (links --check and graph follow them)
//   [[File:x.png|thumb|caption]]              an image, a figure when framed with a caption
//   [https://x words], a bare URL             links
//   * # *# and ; term : text                  lists nested by marker count; a definition a bold term then its text
//   {| … |} with ! |- || !!                   tables, a first row of ! cells the head
//   <ref>…</ref> <ref name=a /> <references/> [n] markers, one footnote block at <references/> (else at the end);
//                                             refs all named fn-1 to fn-n keep those numbers
//   <syntaxhighlight lang> <source lang>      code with its lang; <pre> and lines opening with a space code
//   <blockquote>…</blockquote>                a quote; a last <br />— name in it, as toWikitext writes one, its cite
//   <nowiki>…</nowiki>                        its text as written
//   <br> <br/> <br />                         a line break, as toWikitext writes one; the spaces round it go
//   ---- and __TOC__                          a divider and a toc block
//   [[Category:Docs]]                         meta.tags
// A template {{name|a|b}} keeps its name and plain arguments as words, one notice per name; comments are left out.

import { budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';
import { MAX_DEPTH } from '@portable-doc/validate';

const KEEP = '\uE001'; // <nowiki> text, by number
const REF = '\uE002'; // a <ref>'s marker, by its note's number
const CODE = '\uE003'; // a code tag's text, by number
const NOTES = '\uE004'; // <references/>
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026' };
const decode = (s) =>
  s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (m, d, x, n) => {
    const c = d ? Number(d) : x ? parseInt(x, 16) : undefined;
    return c !== undefined ? (c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m) : (Object.hasOwn(ENTITY, n.toLowerCase()) ? ENTITY[n.toLowerCase()] : m);
  });
// An address as MediaWiki's Sanitizer::cleanUrl makes it: its entities read, then what they made that
// no address holds (a space, a control character, a quote, < > [ ] |) written as %XX.
const address = (s) => decode(s).replace(/[\][<>"\x00-\x20\x7f|]/g, (c) => encodeURIComponent(c));
// An entity at an address's end, whose ; the address keeps though a ; ending one is the sentence's.
const TAIL_ENTITY = /^&(?:[a-z]+|#x[\da-f]+|#\d+)$/i;
const text = (value) => ({ type: 'text', value });
const blank = (l) => /^[ \t]*$/.test(l);
const lines = (s) => '\n'.repeat((s.match(/\n/g) ?? []).length);
const FILE_OPT = /^(?:thumb|thumbnail|frame|framed|frameless|border|left|right|center|centre|none|baseline|middle|sub|super|top|text-top|bottom|text-bottom|upright(?:\s*(?:=\s*)?[\d.]+)?|\d*(?:x\d+)?\s*px|(?:alt|link|page|class|lang|upright)\s*=.*)$/is;
const FRAMED = /^(?:thumb|thumbnail|frame|framed)$/i;
const MARKS = /^([*#;:]+)[ \t]*(.*)$/;
const FIRST = /^(?:={1,6}.*=[ \t]*$|-{4,}|[*#;:]|[ \t]*\{\||[ \t]*__TOC__[ \t]*$| |\uE003\d+\uE003[ \t]*$|[ \t]*\uE004)/;
// A <blockquote> opening a line, the name ended by a space, / or >, its attributes with it (a quoted
// value may hold a >); each piece of it starts with a character no other piece does, so it is read in one pass.
const QUOTE_OPEN = /^[ \t]*<blockquote(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/i;
// A </blockquote>, or an inline <code> or <tt> whose words hold one that closes nothing.
const QUOTE_CLOSE_OR_CODE = /<\/blockquote\s*>|<(code|tt)>/gi;
const CODE_CLOSE = { code: /<\/code>/g, tt: /<\/tt>/g };
const BR_ALL = /<br\s*\/?>/gi;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') last.value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}

// A <br>, read as a { type: 'br' } node until tidy makes it a line end, so the spaces tidy collapses
// (a source line end among them) never take it: toWikitext writes a line break in words as <br />.
const BREAK = 'br';
const isSpace = (c) => c === ' ' || c === '\t';

/**
 * `nodes` with each <br>, at any depth, a \n in the text, the spaces and tabs on either side of it dropped.
 * A text's pieces are gathered in a list and joined once, as it ends: a string grown by += and read
 * from its end at each break would be copied whole at each one.
 */
function breaks(nodes) {
  if (!nodes.some((n) => n.type === BREAK || n.children)) return nodes;
  const out = [];
  let parts = []; // the text being gathered, in pieces
  let after = false; // just after a break: the next text's leading spaces go
  const flush = () => {
    const value = parts.join('');
    if (value !== '') out.push(text(value));
    parts = [];
  };
  for (const n of nodes) {
    if (n.type === BREAK) {
      // The spaces and tabs before it, walked back over the pieces; a piece they empty goes.
      while (parts.length) {
        const piece = parts.at(-1);
        let end = piece.length;
        while (end > 0 && isSpace(piece[end - 1])) end--;
        if (end > 0) {
          parts[parts.length - 1] = piece.slice(0, end);
          break;
        }
        parts.pop();
      }
      parts.push('\n');
      after = true;
      continue;
    }
    if (n.type === 'text') {
      let from = 0;
      if (after) while (from < n.value.length && isSpace(n.value[from])) from++;
      if (from < n.value.length) {
        parts.push(from ? n.value.slice(from) : n.value);
        after = false;
      }
      continue;
    }
    flush();
    after = false;
    out.push(n.children ? { ...n, children: breaks(n.children) } : n);
  }
  flush();
  return out;
}

/** A run of inline nodes with spaces collapsed and trimmed at both ends, each <br> in it a line end. */
function tidy(nodes) {
  const out = breaks(merge(nodes.map((n) => (n.type === 'text' ? text(n.value.replace(/[ \t\n]+/g, ' ')) : n))));
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}

/** Inline nodes with each file node as its alt text: inside a mark or link, a list item, a cell or a heading. */
const unfile = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.image.alt ?? '') : n)));
const flat = (nodes) => tidy(unfile(nodes));
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : n.type === BREAK ? '\n' : plain(n.children ?? []))).join('');

/** `s` split at each | outside [[ ]], [ ] and { }. */
function pipes(s) {
  const out = [''];
  let depth = 0;
  for (const c of s) {
    if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && depth > 0) depth--;
    if (c === '|' && depth === 0) out.push('');
    else out[out.length - 1] += c;
  }
  return out;
}

/** Where `s`'s first : outside [[ ]] and [ ] is, not one of ://; else -1. */
function colon(s) {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '[') depth++;
    else if (s[i] === ']' && depth > 0) depth--;
    else if (s[i] === ':' && depth === 0 && !s.startsWith('//', i + 1)) return i;
  }
  return -1;
}

// The first of the sorted `list` at `from` or after, else -1: a binary search.
function firstFrom(list, from) {
  if (!list) return -1;
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] >= from) hi = mid;
    else lo = mid + 1;
  }
  return lo < list.length ? list[lo] : -1;
}

/**
 * `s` with each {{…}} template replaced, innermost first, as replacing /\{\{([^{}]*)\}\}/g again and
 * again until nothing changes would, in one pass. A run of { opens a template with each pair from
 * its end (an odd one left over is a {), and a run of } closes the innermost open one with each pair
 * from its start (an odd one left over is a }); a lone { or } inside a template keeps it, and all
 * around it, as written, as the regex never matches it. `expand(inner, match, pass, line, at)` gives
 * a template's text: `pass` is the round of the regex that would have replaced it (1 the innermost),
 * `line` (from 1) and `at` where its {{ is. Each template read is charged its text on `meter`; past
 * the budget the rest stay as written.
 */
function templates(s, meter, expand) {
  const breaks = [];
  for (let k = s.indexOf('\n'); k !== -1; k = s.indexOf('\n', k + 1)) breaks.push(k);
  const lineAt = (at) => {
    let lo = 0;
    let hi = breaks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (breaks[mid] < at) lo = mid + 1;
      else hi = mid;
    }
    return lo + 1;
  };
  const stack = []; // { text, at, pass, kept }: the text inside so far, where its {{ is, its children's deepest pass, kept as written
  let out = '';
  const put = (t, keep = false) => {
    if (!stack.length) out += t;
    else {
      stack.at(-1).text += t;
      if (keep) stack.at(-1).kept = true;
    }
  };
  const runs = /\{+|\}+/g;
  let at = 0;
  for (let m = runs.exec(s); m; m = runs.exec(s)) {
    put(s.slice(at, m.index));
    at = m.index + m[0].length;
    const n = m[0].length;
    if (m[0][0] === '{') {
      if (n % 2) put('{', true);
      for (let k = n % 2; k < n; k += 2) stack.push({ text: '', at: m.index + k, pass: 0, kept: false });
      continue;
    }
    let k = 0;
    for (; k + 2 <= n && stack.length && !stack.at(-1).kept; k += 2) {
      const t = stack.pop();
      const match = `{{${t.text}}}`;
      if (!meter.spend(match.length)) {
        // Past the budget: this one and every one still open stay as written.
        stack.push(t);
        break;
      }
      const pass = t.pass + 1;
      if (stack.length) stack.at(-1).pass = Math.max(stack.at(-1).pass, pass);
      put(expand(t.text, match, pass, lineAt(t.at), t.at));
    }
    if (k < n) put('}'.repeat(n - k), true);
  }
  put(s.slice(at));
  // Templates never closed are as written, each inside the one around it.
  while (stack.length) {
    const t = stack.pop();
    put(`{{${t.text}`, true);
  }
  return out;
}

// INLINE's alternatives, tried at each place in its order: ''''' ''' '' marks, [[ ]], [url words],
// a bare URL, <code> <tt> <s> <u> <b> and <i>, <br>, held text and magic words. The ones that may scan far
// for a closer that never comes (a mark's quotes, a [url's ], a <code>'s or <s>'s close) find it
// from lists made in one pass over the run; the rest are sticky regexes whose scans stop at the
// next bracket or space.
const WIKILINK = /\[\[((?:[^[\]]|\[\[[^[\]]*\]\]|\[[^[\]]*\])+)\]\]([a-z]*)/y;
// An address ends at a held piece (<nowiki>, a ref, code), as MediaWiki's ends at its strip
// marker; in [url words] the words may then follow it with no space.
const EXTERNAL = /\[((?:https?|ftp|mailto):[^\s\]\uE001-\uE004]+)(?:[ \t]*([^\]]*))?\]/y;
// A bare address ends before '' or more: MediaWiki reads a run's quotes as <i> or <b> before it reads
// bare addresses, so https://a.b/c'''x''' is the address https://a.b/c then a bold x. One ' is the address's.
const BARE = /((?:https?|ftp):\/\/(?:[^\s<>[\]{}|"'\uE001-\uE004]|'(?!'))*[^\s<>[\]{}|"'.,;:!?)\uE001-\uE004])/y;
// A held piece: no address or page name holds one.
const HOLDS = /[\uE001-\uE004]/;
const BR = /<br\s*\/?>/y;
const HELD = /\uE001(\d+)\uE001|\uE002(\d+)\uE002|\uE003(\d+)\uE003|\uE004/y;
const MAGIC = /__[A-Z]+__/y;
// The tags read as marks, each closed where it balances: toWikitext writes <s> and <u>, and <b> and <i>
// for a bold or italic whose words start or end in another mark's quotes, as bold italic does.
const TAG_MARKS = { s: 'strikethrough', u: 'underline', b: 'strong', i: 'em' };
const INLINE_START = /['[hf<_\uE001-\uE004]/g;
const QUOTES = /'+/g;
const LINE_END = /[\n\r\u2028\u2029]/g;

/**
 * The matches of INLINE in `s`, as INLINE.exec would give them from `from` on: exec(from) is
 * { m, end } (m as the regex's match, end its lastIndex) or null. `from` only grows. Two ways
 * from INLINE: an <s>, <u>, <b> or <i> closes at the close that balances it, not the first, and with
 * `marks` false neither is read (their tags are words).
 */
function inlineMatches(s, marks = true, linked = false) {
  const lists = new Map();
  const at = new Map();
  const firstIn = (key, make, from) => {
    if (!lists.has(key)) {
      lists.set(key, make());
      at.set(key, 0);
    }
    const list = lists.get(key);
    let k = at.get(key);
    while (k < list.length && list[k] < from) k++;
    at.set(key, k);
    return k < list.length ? list[k] : -1;
  };
  // Where each run of exactly n quotes starts: a mark's closer ('' or ''' or ''''') is one.
  const runs = (n) => () => [...s.matchAll(QUOTES)].filter((r) => r[0].length === n).map((r) => r.index);
  const lineEnd = (from) => {
    const j = firstIn('break', () => [...s.matchAll(LINE_END)].map((m) => m.index), from);
    return j === -1 ? s.length : j;
  };
  const every = (needle) => () => {
    const out = [];
    for (let j = s.indexOf(needle); j !== -1; j = s.indexOf(needle, j + 1)) out.push(j);
    return out;
  };
  // The <code>…</code> and <tt>…</tt> runs the reading opens, read as inline reads them: this
  // level's matches with <s> <u> <b> and <i> as words (a mark's words are read as if in its place),
  // and the words of each '' ''' or ''''' run, [url words] link and [[ ]] read again as their own string,
  // so no scan there runs past their close, and a <code> they swallow holds nothing. Each level
  // reads its runs' words once, as inline does, to MAX_DEPTH.
  let codeRuns;
  const codeIn = (run, offset, depth, inLink) => {
    if (depth >= MAX_DEPTH) return;
    const flat = inlineMatches(run, false);
    for (let from = 0, r; (r = flat.exec(from)); from = r.end) {
      const { m } = r;
      // In a link's words a link is its words as written, as inline reads it: no code opens in it.
      if (inLink && (m[4] !== undefined || m[6] !== undefined || m[8] !== undefined)) continue;
      const quotes = m[1] !== undefined ? 1 : m[2] !== undefined ? 2 : m[3] !== undefined ? 3 : 0;
      if (quotes) codeIn(m[quotes], offset + m.index + [0, 5, 3, 2][quotes], depth + 1, inLink);
      else if (m[6] !== undefined && m[7]?.trim()) {
        const words = m[7].trim();
        codeIn(words, offset + r.end - 1 - m[7].length + m[7].indexOf(words), depth + 1, true);
      } else if (m[4] !== undefined) wikiCode(m[4], offset + m.index + 2, depth + 1, inLink);
      else if (m[9] !== undefined) codeRuns.push([offset + m.index, offset + r.end]);
    }
  };
  // A [[ ]]'s words as wiki() reads them, each read for code as its own string at its place in the
  // run: a file's caption, a wikilink's words after its first |, else its page (both in a link); a
  // category and an empty page have none (wiki() writes the latter as words), and a page name holding
  // a held piece is read whole, as inline then reads it.
  const wikiCode = (inner, offset, depth, inLink) => {
    const parts = pipes(inner);
    const at = [0];
    for (let k = 1; k < parts.length; k++) at.push(at[k - 1] + parts[k - 1].length + 1);
    const read = (k, words, linkWords) => words && codeIn(words, offset + at[k] + parts[k].indexOf(words), depth, linkWords);
    const target = parts[0].trim();
    const page = target.replace(/^:/, '');
    if (HOLDS.test(parts[0])) codeIn(inner, offset, depth, inLink);
    else if (/^(?:Category):/i.test(target)) return;
    else if (/^(?:File|Image):/i.test(target)) {
      const k = parts.findLastIndex((o, j) => j > 0 && o.trim() !== '' && !FILE_OPT.test(o.trim()));
      if (k > 0) read(k, parts[k].trim(), false);
    } else if (page === '') return;
    else if (parts.length > 1 && parts.slice(1).join('|').trim() !== '') codeIn(inner.slice(at[1]), offset + at[1], depth, true);
    else read(0, page, true);
  };
  const codeSpans = () => {
    if (!codeRuns) {
      codeRuns = [];
      codeIn(s, 0, 0, linked);
    }
    return codeRuns;
  };
  // Positions (in order) outside every code run: a tag inside one is the code's words.
  const outsideCode = (positions) => {
    const runs = codeSpans();
    let r = 0;
    return positions.filter((p) => {
      while (r < runs.length && runs[r][1] <= p) r++;
      return !(r < runs.length && runs[r][0] <= p);
    });
  };
  // Each <s>, <u>, <b> or <i> to the close that balances it, from one pass over the run's tags with a
  // stack: an open never closed has none, a close with nothing open is words, and neither counts
  // inside <code> or <tt>, whose words they are.
  const balanced = new Map();
  const closeOf = (tag, i) => {
    if (!balanced.has(tag)) {
      const opens = outsideCode(every(`<${tag}>`)());
      const closes = outsideCode(every(`</${tag}>`)());
      const pairs = new Map();
      const open = [];
      for (let a = 0, b = 0; b < closes.length;) {
        if (a < opens.length && opens[a] < closes[b]) open.push(opens[a++]);
        else if (open.length) pairs.set(open.pop(), closes[b++]);
        else b++;
      }
      balanced.set(tag, pairs);
    }
    return balanced.get(tag).get(i) ?? -1;
  };
  const match = (index, text, groups) => {
    const m = [text, ...Array(13).fill(undefined)];
    for (const [g, v] of groups) m[g] = v;
    m.index = index;
    return { m, end: index + text.length };
  };
  const sticky = (re, i, first) => {
    re.lastIndex = i;
    const r = re.exec(s);
    return r && match(i, r[0], r.slice(1).map((v, k) => [first + k, v]));
  };
  // ''x'' and the rest: n quotes and no more, then the first run of exactly n on the same line, a character on.
  const mark = (i, n, group) => {
    if (!s.startsWith("'".repeat(n), i) || s[i + n] === "'") return null;
    const j = firstIn(`q${n}`, runs(n), i + n + 1);
    return j !== -1 && lineEnd(i + n) >= j ? match(i, s.slice(i, j + n), [[group, s.slice(i + n, j)]]) : null;
  };
  const tryAt = (i) => {
    const c = s[i];
    if (c === "'") return mark(i, 5, 1) ?? mark(i, 3, 2) ?? mark(i, 2, 3);
    if (c === '[') {
      if (s[i + 1] === '[') {
        const r = sticky(WIKILINK, i, 4);
        if (r) return r;
      }
      // [url words]: its ] is the first after it; with none, it is no link.
      if (firstIn(']', every(']'), i) !== -1) return sticky(EXTERNAL, i, 6);
      return null;
    }
    if (c === 'h' || c === 'f') {
      const r = sticky(BARE, i, 8);
      // A ; that ends an entity is the address's (?a=1&amp; ends in &), as MediaWiki keeps it.
      if (r && s[r.end] === ';' && TAIL_ENTITY.test(r.m[8].slice(r.m[8].lastIndexOf('&')))) return match(i, `${r.m[0]};`, [[8, `${r.m[8]};`]]);
      return r;
    }
    if (c === '<') {
      const tag = (marks ? ['code', 'tt', ...Object.keys(TAG_MARKS)] : ['code', 'tt']).find((name) => s.startsWith(`<${name}>`, i));
      if (tag) {
        const mark = Object.hasOwn(TAG_MARKS, tag);
        const j = mark ? closeOf(tag, i) : firstIn(`</${tag}>`, every(`</${tag}>`), i + tag.length + 2);
        const group = mark ? 14 : 9;
        if (j !== -1) return match(i, s.slice(i, j + tag.length + 3), [[group, tag], [group + 1, s.slice(i + tag.length + 2, j)]]);
      }
      return sticky(BR, i, 99);
    }
    if (c === '_') return sticky(MAGIC, i, 99);
    return sticky(HELD, i, 11);
  };
  const start = new RegExp(INLINE_START);
  return {
    exec(from) {
      start.lastIndex = from;
      for (let c = start.exec(s); c; c = start.exec(s)) {
        const r = tryAt(c.index);
        if (r) return r;
        start.lastIndex = c.index + 1;
      }
      return null;
    },
  };
}

// Each match of the global `re` in `s` as [index, end], by key(m) (its name, lower case) when given.
function places(s, re, key = () => '') {
  const out = new Map();
  for (const m of s.matchAll(re)) {
    const k = key(m);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push([m.index, m.index + m[0].length]);
  }
  return out;
}

// The [index, end] of the first of `list` (sorted [index, end] pairs) at `from` or after, else null.
function pairFrom(list, from) {
  if (!list) return null;
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid][0] >= from) hi = mid;
    else lo = mid + 1;
  }
  return lo < list.length ? list[lo] : null;
}

/**
 * `s` with each <open …>body</close> replaced as String.replace with
 * /<(name)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi would replace it, in one pass: `opener` (global) finds
 * each <name at a word's end, its tag runs to the first > after it, and its close is the first
 * of `closer`'s matches (global, the name its first group) after that, found by binary search,
 * not by a scan from each opener. `alone(at, gt)`, when given, may take a tag that is whole by
 * itself (<ref … />) and return its replacement; `replace(match, name, attrs, body)` the rest.
 */
function replacePaired(s, opener, closer, replace, alone = null) {
  return pairedParts(s, opener, closer, replace, alone).join('');
}

/**
 * replacePaired's text as its parts, in order: the text between the tags as strings, and each
 * tag's replacement as `replace` or `alone` gave it, kept out of the text (a ref read before its
 * number is known), so nothing in the text can stand for one.
 */
function pairedParts(s, opener, closer, replace, alone = null) {
  const closes = places(s, closer, (m) => m[1].toLowerCase());
  const parts = [];
  let at = 0;
  let gt = -1;
  const open = new RegExp(opener);
  for (let m = open.exec(s); m; m = open.exec(s)) {
    const i = m.index;
    if (gt < i) gt = s.indexOf('>', i);
    if (gt === -1) break;
    const whole = alone?.(i, gt, m);
    const name = m[1].toLowerCase();
    const close = whole === undefined || whole === null ? pairFrom(closes.get(name), gt + 1) : null;
    if ((whole === undefined || whole === null) && !close) {
      open.lastIndex = i + 1;
      continue;
    }
    const end = close ? close[1] : gt + 1;
    parts.push(s.slice(at, i), close ? replace(s.slice(i, end), m[1], s.slice(i + m[0].length, gt), s.slice(gt + 1, close[0])) : whole);
    at = end;
    open.lastIndex = end;
  }
  parts.push(s.slice(at));
  return parts;
}

/**
 * A MediaWiki page's wikitext as { doc, notices }: the doc { title?, meta?: { tags }, blocks } and one notice { code: 'wikitext_template_kept', name, path, line, fix } per template name.
 * `limits` are readMarkdown's (merged over IMPORT_WORK): the import's work is counted on one meter
 * (import-work.js), and from the block where it passes the budget the rest of the text is one
 * paragraph of plain text with one { code: 'import_work_spent', rule: 'budget', path, line, lines } notice.
 */
export function fromWikitext(wikitext, limits) {
  const meter = meterFor(limits);
  const kept = [];
  const code = [];
  const notes = [];
  const named = new Map();
  const tags = [];
  const found = [];
  // Code tags and <nowiki> first, as written; then comments, templates and refs. Each keeps its line
  // count. Each is read in one pass: a tag's close is found from a list of every close, not by a
  // scan from each opener to a close that may never come.
  let src = (typeof wikitext === 'string' ? wikitext : '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  src = replacePaired(src, /<(syntaxhighlight|source|pre)\b/gi, /<\/(syntaxhighlight|source|pre)\s*>/gi, (m, tag, attrs, body) => {
    const lang = /\blang\s*=\s*["']?([\w+#.-]+)/i.exec(attrs)?.[1];
    code.push({ value: (tag.toLowerCase() === 'pre' ? decode(body) : body).replace(/^\n|\n[ \t]*$/g, ''), ...(lang && tag.toLowerCase() !== 'pre' ? { lang: lang.toLowerCase() } : {}) });
    return `${CODE}${code.length - 1}${CODE}${lines(m)}`;
  });
  // Text as written, each held piece (nowiki, code, a ref's marker) put back as its words.
  const plainText = (s) => s.replace(/\uE001(\d+)\uE001|\uE002(\d+)\uE002|\uE003(\d+)\uE003|\uE004/g, (m, k, r, c) => (k !== undefined ? kept[Number(k)] ?? '' : r !== undefined ? `[${r}]` : c !== undefined ? code[Number(c)]?.value ?? '' : ''));
  // <nowiki>…</nowiki> (no attributes) or <nowiki/>: as /<nowiki>([\s\S]*?)<\/nowiki>|<nowiki\s*\/>/gi.
  // A <nowiki/> is held as empty text, so the quote runs on each side of it stay two runs.
  const keep = (body) => (kept.push(body), `${KEEP}${kept.length - 1}${KEEP}`);
  src = replacePaired(
    src,
    /<(nowiki)(?=>|\s*\/>)/gi,
    /<\/(nowiki)>/gi,
    (m, tag, attrs, body) => keep(decode(body)),
    (i, gt) => (src[i + 7] === '>' ? null : keep('')),
  ).replace(/<!--[\s\S]*?(?:-->|$)/g, lines);
  // Templates, innermost first, as /\{\{([^{}]*)\}\}/g replaced again and again until none is
  // left: in one pass, a stack of the {{ open, each closed by the }} that would close it there.
  src = templates(src, meter, (inner, m, depth, line, at) => {
    const [first, ...args] = pipes(inner).map((p) => p.trim());
    const name = first.replace(/^(?:subst|safesubst|msgnw|Template):/i, '').trim();
    if (/^(?:reflist|references)$/i.test(name)) return `${NOTES}${lines(m)}`;
    if (name === '') return lines(m);
    found.push({ name: plainText(name), line, depth, at });
    const plainArgs = args.filter((a) => a !== '' && !/^[^=[\]]*=/.test(a));
    return `${plainArgs.length ? `${name}: ${plainArgs.join(', ')}` : name}${lines(m)}`;
  });
  // A template's notice is at its first use in the order the passes met them: by nesting, then place.
  found.sort((a, b) => a.depth - b.depth || a.at - b.at);
  const seen = new Set();
  for (let k = 0; k < found.length; k++) if (seen.has(found[k].name) || !seen.add(found[k].name)) found[k] = null;
  for (let k = found.length - 1; k >= 0; k--) if (!found[k]) found.splice(k, 1);
  const refName = (attrs) => /\bname\s*=\s*["']?([^"'/>]+?)["']?\s*(?:\/|$|\s\w+=)/i.exec(attrs.replace(/\s+/g, ' '))?.[1]?.trim();
  // <ref … /> (its / just before its first >) or <ref …>…</ref>, as /<ref\b([^>]*?)\/>|<ref\b([^>]*)>([\s\S]*?)<\/ref\s*>/gi,
  // read in one pass. The numbers depend on every ref's name, so each ref is kept out of the text,
  // as its own part, until all are read: nothing in the text can stand for one.
  const hold = (m, attrs, body) => ({ m, name: refName(attrs ?? ''), body });
  const parts = pairedParts(src, /<(ref)\b/gi, /<\/(ref)\s*>/gi, (m, tag, attrs, body) => hold(m, attrs, body), (i, gt) => (src[gt - 1] === '/' && gt - 1 >= i + 4 ? hold(src.slice(i, gt + 1), src.slice(i + 4, gt - 1)) : null));
  const found$ = parts.filter((p) => typeof p !== 'string');
  // toWikitext names each note fn-n by its number: when every ref is so named, 1 to n with none
  // missing, each note keeps its number, though a later one is cited first; else notes count up as cited.
  const nums = found$.map((r) => Number(/^fn-([1-9]\d*)$/.exec(r.name ?? '')?.[1]));
  const numbered = nums.length > 0 && nums.every((n) => n > 0) && new Set(nums).size === nums.reduce((a, b) => Math.max(a, b), 0);
  src = parts
    .map((p) => {
      if (typeof p === 'string') return p;
      const { m, name, body } = p;
      let n = name && named.get(name);
      if (!n) {
        if (numbered) n = Number(name.slice(3));
        else n = notes.push('');
        notes[n - 1] = body ?? '';
        if (name) named.set(name, n);
      } else if (body && !notes[n - 1]) notes[n - 1] = body;
      return `${REF}${n}${REF}${lines(m)}`;
    })
    .join('');
  src = replacePaired(src, /<(references)\b/gi, /<\/(references)\s*>/gi, (m) => `${NOTES}${lines(m)}`, (i, gt) => (src[gt - 1] === '/' && gt - 1 >= i + 11 ? `${NOTES}${lines(src.slice(i, gt + 1))}` : null));

  // ''''' ''' '' (an edge ' left for the outer run), [[ ]] with one level of [[ ]] or [ ] inside, [url words], a bare URL, <code>, <s> <u> <b> and <i>, <br>, held text, magic words.
  // INLINE, read by inlineMatches without its scans for a closer that never comes, and with an
  // <s>, <u>, <b> or <i> closed where it balances (INLINE's lazy ([\s\S]*?) would take the first close):
  // /'''''(?!')(.+?)(?<!')'''''(?!')|'''(?!')(.+?)(?<!')'''(?!')|''(?!')(.+?)(?<!')''(?!')|\[\[((?:[^[\]]|\[\[[^[\]]*\]\]|\[[^[\]]*\])+)\]\]([a-z]*)|\[((?:https?|ftp|mailto):[^\s\]\uE001-\uE004]+)(?:[ \t]*([^\]]*))?\]|((?:https?|ftp):\/\/(?:[^\s<>[\]{}|"'\uE001-\uE004]|'(?!'))*[^\s<>[\]{}|"'.,;:!?)\uE001-\uE004])|<(code|tt)>([\s\S]*?)<\/\9>|<br\s*\/?>|\uE001(\d+)\uE001|\uE002(\d+)\uE002|\uE003(\d+)\uE003|\uE004|__[A-Z]+__|<(s|u|b|i)>([\s\S]*?)<\/\14>/g

  // `depth` counts the runs this one is inside. From MAX_DEPTH on, as all through code, <s> <u> <b> and <i>
  // are words: marks nest no deeper than validate allows, and each run inside is read once a level.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1)) return s ? [text(decode(plainText(s)))] : [];
    const out = [];
    let at = 0;
    const matches = inlineMatches(s, depth < MAX_DEPTH, linked);
    const inner = (run, inLink = linked) => unfile(inline(run, inLink, depth + 1));
    for (let r; (r = matches.exec(at));) {
      const { m } = r;
      out.push(text(decode(s.slice(at, m.index))));
      at = r.end;
      const isLink = m[4] !== undefined || m[6] !== undefined || m[8] !== undefined;
      // A bare address's entities read as MediaWiki reads them (&amp; is &), as in the text around it.
      const bare = m[8] === undefined ? undefined : address(m[8]);
      if (linked && isLink) out.push(text(bare ?? plainText(m[0])));
      else if (m[1] !== undefined) out.push({ type: 'strong', children: [{ type: 'em', children: inner(m[1]) }] });
      else if (m[2] !== undefined) out.push({ type: 'strong', children: inner(m[2]) });
      else if (m[3] !== undefined) out.push({ type: 'em', children: inner(m[3]) });
      else if (m[4] !== undefined) {
        // A page name holding a held piece is no page, as in MediaWiki: its [[ is text.
        const parts = pipes(m[4]);
        const nodes = HOLDS.test(parts[0]) ? [text('[['), ...inline(`${m[4]}]]${m[5]}`, linked, depth + 1)] : wiki(parts, m[5], depth + 1);
        for (const node of nodes) out.push(node);
      } else if (m[6] !== undefined) {
        // Its words read first, held pieces put back: words that come to nothing show the address.
        const url = address(m[6]);
        const href = safeUrl(url);
        const words = m[7]?.trim() ? inner(m[7].trim(), true) : [];
        const shown = words.length ? words : [text(url)];
        if (href === null) for (const node of shown) out.push(node);
        else out.push({ type: 'link', href, children: shown });
      } else if (bare !== undefined) {
        // Through safeUrl, as [url words] is: an address it drops (ftp:) is its words.
        const href = safeUrl(bare);
        out.push(href === null ? text(bare) : { type: 'link', href, children: [text(bare)] });
      }
      // In code, <s> <u> <b> and <i> stay its words (<code><s>x</s></code> is the code <s>x</s>), as before they were read.
      else if (m[9] !== undefined) out.push({ type: 'code', value: plain(inline(m[10], true, MAX_DEPTH)) });
      else if (m[11] !== undefined) out.push(text(kept[Number(m[11])] ?? ''));
      else if (m[12] !== undefined) out.push(text(`[${m[12]}]`));
      else if (m[13] !== undefined) out.push({ type: 'code', value: code[Number(m[13])]?.value ?? '' });
      else if (m[14] !== undefined) {
        // Its line ends are spaces, as in the paragraph around it; an empty pair marks nothing.
        const kids = inner(m[15]).map((n) => (n.type === 'text' ? text(n.value.replace(/[ \t\n]+/g, ' ')) : n));
        if (kids.length) out.push({ type: TAG_MARKS[m[14]], children: kids });
      }
      else if (m[0].startsWith('<br')) out.push({ type: BREAK });
    }
    out.push(text(decode(s.slice(at))));
    return merge(out);
  }

  /** [[…]]'s parts as nodes: a category a tag (no node), a file one { type: 'file' } node, else a wikilink. */
  function wiki([first, ...rest], trail, depth = 0) {
    const target = first.trim();
    if (/^(?:Category):/i.test(target)) {
      const tag = target.replace(/^[^:]*:/, '').trim();
      if (tag && !tags.includes(tag)) tags.push(tag);
      return [];
    }
    if (/^(?:File|Image):/i.test(target)) {
      const src = safeImageUrl(target.replace(/^[^:]*:/, '').trim().replace(/ /g, '_'));
      const opts = rest.map((o) => o.trim());
      const caption = tidy(inline(opts.filter((o) => o !== '' && !FILE_OPT.test(o)).at(-1) ?? '', false, depth));
      const alt = plainText(opts.find((o) => /^alt\s*=/i.test(o))?.replace(/^alt\s*=\s*/i, '') ?? '');
      const size = /^(\d*)(?:x(\d+))?\s*px$/i.exec(opts.find((o) => /^\d*(?:x\d+)?\s*px$/i.test(o)) ?? '');
      if (src === null) return caption;
      const image = { type: 'image', src, ...(alt || caption.length ? { alt: alt || plain(caption) } : {}), ...(size?.[1] ? { width: Number(size[1]) } : {}), ...(size?.[2] ? { height: Number(size[2]) } : {}) };
      return [{ type: 'file', image, caption: opts.some((o) => FRAMED.test(o)) ? plain(caption) : '' }];
    }
    const page = target.replace(/^:/, '');
    const words = rest.length && rest.join('|').trim() !== '' ? rest.join('|') : page;
    return page === '' ? [text(`[[${first}]]`)] : [{ type: 'wikilink', target: page, children: unfile(inline(`${words}${trail}`, true, depth)) }];
  }

  const all = src.split('\n');
  // Where each line starts in src, and how long it was: a line read in part keeps its end, so where
  // what is left of it starts is its start plus its length less what is left.
  const lineAt = [];
  const lineLength = all.map((l) => l.length);
  for (let i = 0, at = 0; i < all.length; at += all[i].length + 1, i++) lineAt.push(at);
  const leftAt = (j) => lineAt[j] + lineLength[j] - all[j].length;
  // Each </blockquote> in src, where it starts and ends, found once in one pass, so each quote finds
  // its close by a binary search, not by a scan from each opener to a close that may never come.
  // One in an inline <code> or <tt> (lower case, as the inline reader reads them) is its words; a
  // <code> no close follows is a word, and once one has none, no later one of its kind has either.
  const quoteCloses = [];
  const quoteEnds = new Map();
  const unclosed = new Set();
  QUOTE_CLOSE_OR_CODE.lastIndex = 0;
  for (let c; (c = QUOTE_CLOSE_OR_CODE.exec(src)); ) {
    if (c[1] === undefined) {
      quoteCloses.push(c.index);
      quoteEnds.set(c.index, c.index + c[0].length);
    } else if (Object.hasOwn(CODE_CLOSE, c[1]) && !unclosed.has(c[1])) {
      const shut = CODE_CLOSE[c[1]];
      shut.lastIndex = QUOTE_CLOSE_OR_CODE.lastIndex;
      const e = shut.exec(src);
      if (e) QUOTE_CLOSE_OR_CODE.lastIndex = e.index + e[0].length;
      else unclosed.add(c[1]);
    }
  }
  const blocks = [];
  const starts = [];
  const own = (b, line) => {
    blocks.push(b);
    starts.push(line);
  };
  let notesAt = null;
  let cut = null;
  const counted = all.at(-1) === '' ? all.length - 1 : all.length;
  // Each block is charged the bytes of its lines; past the budget the rest is one paragraph of plain
  // text. The block that passed it kept the rest of its words as text, so the notice starts there.
  let last = null;
  const passed = (k, at) => {
    if (!cut && k < counted) cut = { ...budgetNotice(meter, '/blocks', k + 1, counted - k), at };
  };
  let k = 0;
  for (let charged = 0; k < all.length;) {
    for (; charged < k; charged++) meter.spend(all[charged].length + 1);
    if (meter.over) {
      const words = decode(plainText(all.slice(k).join(' '))).replace(/\s+/g, ' ').trim();
      if (last !== null) passed(last, last + 1);
      if (words) own({ type: 'paragraph', content: [text(words)] }, k + 1);
      passed(k, words ? k + 1 : null);
      break;
    }
    last = k;
    const l = all[k];
    const line = k + 1;
    let m;
    let close;
    if (blank(l)) k++;
    else if ((m = /^(={1,6})(.+)\1[ \t]*$/.exec(l)) && m[2].trim()) {
      const content = flat(inline(m[2]));
      if (content.length) own({ type: 'heading', level: m[1].length, content }, line);
      k++;
    } else if (/^-{4,}/.test(l)) {
      own({ type: 'divider' }, line);
      all[k] = l.replace(/^-+/, '');
      if (blank(all[k])) k++;
    } else if (/^[ \t]*__TOC__[ \t]*$/.test(l)) {
      own({ type: 'toc' }, line);
      k++;
    } else if ((m = /^\uE003(\d+)\uE003[ \t]*$/.exec(l))) {
      own({ type: 'code', ...code[Number(m[1])] }, line);
      k++;
    } else if (/^[ \t]*\uE004/.test(l)) {
      if (!notesAt) own((notesAt = { type: 'footnote', notes: [] }), line);
      k++;
    } else if (/^[ \t]*\{\|/.test(l)) {
      let j = k + 1;
      for (let depth = 1; j < all.length && depth > 0; j++) depth += /^[ \t]*\{\|/.test(all[j]) ? 1 : /^[ \t]*\|\}/.test(all[j]) ? -1 : 0;
      own(table(all.slice(k + 1, j - 1)), line);
      k = j;
    } else if (MARKS.test(l)) {
      const entries = [];
      for (; k < all.length && (m = MARKS.exec(all[k])); k++) entries.push({ marks: m[1].slice(0, 8), words: m[2] });
      for (const b of list(entries, 0)) own(b, line);
    } else if ((m = QUOTE_OPEN.exec(l)) && (close = quoteClose(k, m[0].length)) !== null) {
      // A quote, from its <blockquote> to the first </blockquote>; what follows the close on its line is
      // read next, its leading spaces left out (they open no code there).
      const [j, at, end] = close;
      const inner = j === k ? l.slice(m[0].length, at) : [l.slice(m[0].length), ...all.slice(k + 1, j), all[j].slice(0, at)].join('\n');
      const quote = quoteOf(inner);
      if (quote) own(quote, line);
      all[j] = all[j].slice(end).replace(/^[ \t]+/, '');
      k = blank(all[j]) ? j + 1 : j;
    } else if (l.startsWith(' ')) {
      const body = [];
      for (; k < all.length && all[k].startsWith(' ') && !blank(all[k]); k++) body.push(all[k].slice(1));
      own({ type: 'code', value: decode(plainText(body.join('\n'))) }, line);
    } else {
      const words = [];
      do words.push(all[k++]);
      while (k < all.length && !blank(all[k]) && !FIRST.test(all[k]) && !QUOTE_OPEN.test(all[k]));
      // A paragraph; each file link in it an image or figure block of its own, where it stands.
      let run = [];
      const flush = () => {
        const content = tidy(run);
        if (content.length) own({ type: 'paragraph', content }, line);
        run = [];
      };
      for (const n of inline(words.join('\n'))) {
        if (n.type !== 'file') run.push(n);
        else {
          flush();
          own(n.caption ? { type: 'figure', child: n.image, caption: n.caption } : n.image, line);
        }
      }
      flush();
    }
  }

  /** The line src's offset `at` is in: the last line starting at or before it, by a binary search. */
  function lineOf(at) {
    let lo = 0;
    let hi = lineAt.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (lineAt[mid] <= at) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }

  /**
   * Where the </blockquote> closing a quote opened on line `k` (its opener `from` long) is: its line,
   * and where its tag starts and ends in what is left of that line; null when none follows.
   */
  function quoteClose(k, from) {
    const close = firstFrom(quoteCloses, leftAt(k) + from);
    if (close === -1) return null;
    const j = lineOf(close);
    const left = leftAt(j);
    return [j, close - left, quoteEnds.get(close) - left];
  }

  /**
   * A quote's words as a blockquote: a last <br />— name, as toWikitext writes a quote's cite, is its
   * cite, the name's words with any marks in it read and left out; null when it holds neither words nor a cite.
   */
  function quoteOf(inner) {
    let words = inner;
    let cite = '';
    let br = null;
    BR_ALL.lastIndex = 0;
    for (let b; (b = BR_ALL.exec(inner)); ) br = b;
    if (br) {
      const tail = inner.slice(br.index + br[0].length).trim();
      const name = tail.startsWith('—') ? plain(flat(inline(tail.slice(1)))).replace(/\s+/g, ' ').trim() : '';
      if (name) {
        words = inner.slice(0, br.index);
        cite = name;
      }
    }
    const content = flat(inline(words));
    return content.length || cite ? { type: 'blockquote', content, ...(cite ? { cite } : {}) } : null;
  }

  /** A {| … |} table's inner lines as a table: |- parts rows, ! and | open cells, a first row of ! cells the head (a table of that row alone a head with no rows). */
  function table(rows) {
    const out = [];
    let row = null;
    for (const raw of rows) {
      const l = raw.trim();
      if (/^\|\+/.test(l) || /^\{\||^\|\}/.test(l)) continue;
      if (/^\|-/.test(l)) row = null;
      else if (/^[!|]/.test(l)) {
        const head = l[0] === '!';
        if (!row) out.push((row = []));
        for (const cell of l.slice(1).split(head ? /!!|\|\|/ : /\|\|/)) {
          const parts = pipes(cell);
          row.push({ head, words: parts.length > 1 ? parts.slice(1).join('|') : cell });
        }
      } else if (row?.length) row.at(-1).words += `\n${raw}`;
    }
    const cells = (r) => r.map((c) => flat(inline(c.words)));
    const filled = out.filter((r) => r.length);
    const hasHead = filled.length > 0 && filled[0].every((c) => c.head);
    return { type: 'table', ...(hasHead ? { head: cells(filled[0]) } : {}), rows: filled.slice(hasHead ? 1 : 0).map(cells) };
  }

  /** List lines from depth `d` as list blocks: one list per run of the same kind (# ordered, * bulleted, ; : definitions). */
  function list(entries, d) {
    const kind = (c) => (c === '#' ? '#' : c === '*' ? '*' : ';');
    const out = [];
    let cur = null;
    let item = null;
    for (let i = 0; i < entries.length;) {
      const { marks, words } = entries[i];
      if (!cur || kind(marks[d]) !== cur.kind) {
        out.push((cur = { kind: kind(marks[d]), items: [] }));
        item = null;
      }
      if (marks.length > d + 1) {
        let j = i;
        while (j < entries.length && entries[j].marks.length > d + 1 && kind(entries[j].marks[d]) === cur.kind) j++;
        if (!item) cur.items.push((item = { content: [], children: [] }));
        for (const child of list(entries.slice(i, j), d + 1)) item.children.push(child);
        i = j;
        continue;
      }
      i++;
      if (marks[d] === ';') {
        const cut = colon(words);
        const [term, def] = cut < 0 ? [words, ''] : [words.slice(0, cut), words.slice(cut + 1)];
        cur.items.push((item = { content: [{ type: 'strong', children: flat(inline(term)) }], children: [], term: !def.trim() }));
        if (def.trim()) item.content = merge([...item.content, text(': '), ...flat(inline(def))]);
      } else if (marks[d] === ':' && item?.term) {
        item.content = merge([...item.content, text(': '), ...flat(inline(words))]);
        item.term = false;
      } else cur.items.push((item = { content: flat(inline(words)), children: [] }));
    }
    return out.map((l) => ({
      type: 'list',
      ordered: l.kind === '#',
      items: l.items.map((it) => (it.children.length ? { content: it.content, children: it.children } : it.content)),
    }));
  }

  if (meter.over && last !== null) passed(last, last + 1);

  if (notes.length) {
    if (!notesAt) own((notesAt = { type: 'footnote', notes: [] }), all.length);
    notesAt.notes = notes.map((n) => ({ text: plain(flat(inline(n))) }));
  } else if (notesAt) {
    starts.splice(blocks.indexOf(notesAt), 1);
    blocks.splice(blocks.indexOf(notesAt), 1);
  }
  // A lone = heading, first, is the page's title.
  let title;
  if (blocks[0]?.type === 'heading' && blocks[0].level === 1 && blocks.filter((b) => b.type === 'heading' && b.level === 1).length === 1) {
    title = plain(blocks.shift().content);
    starts.shift();
  }
  // The block a line is in: the last whose start is at or before it, by a binary search (starts only grow).
  const pathOf = (line) => {
    let lo = 0;
    let hi = starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid] <= line) lo = mid + 1;
      else hi = mid;
    }
    return `/blocks/${Math.max(0, lo - 1)}`;
  };
  const doc = { ...(title ? { title } : {}), ...(tags.length ? { meta: { tags } } : {}), blocks };
  const notices = found.map(({ name, line }) => ({ code: 'wikitext_template_kept', name, path: pathOf(line), line, fix: `the {{${name}}} template has no doc form; its name and plain arguments are kept as text` }));
  if (cut) {
    const { at, ...notice } = cut;
    notices.push(at === null ? notice : { ...notice, path: pathOf(at) });
  }
  return { doc, notices };
}
