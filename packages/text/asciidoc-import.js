// SPDX-License-Identifier: Apache-2.0
// fromAsciiDoc: an AsciiDoc file (Antora pages, .adoc) as a doc. Read line by line, the common subset:
//   = Title, :name: value                      the doc's title; each attribute entry under meta, {name} replaced
//   == to ======                               headings (levels 2 to 6, as Asciidoctor's h2 to h6)
//   [[id]], [#id]                              the next block's id
//   * ** . .. - 1.  [start=N]                  lists, nested by marker
//   [source,lang] ----, ....                   code (lang kept); an indented paragraph is code too
//   |=== with [cols] and a head row            a table (options="header", %header, or a first line then a blank)
//   NOTE: TIP: IMPORTANT: WARNING: CAUTION:    callouts, as [NOTE] ==== blocks, in the tones > [!type] uses
//   [quote,name] ____                          a blockquote, name its cite
//   '''                                        a divider
//   image::src[alt,width,height]               an image
//   *b* **b** _i_ `c`, link:url[words],
//   https://url[words], <<id,words>>           marks, links and cross references (#id)
//   [.underline]#u# [.line-through]#s#         underline and strikethrough, ## where a word touches them
// Anything else keeps its words as a paragraph (an example or sidebar block its blocks), one notice per kind.

import { MAX_DEPTH } from '@portable-doc/validate';
import { toneOf } from './admonition-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { inlineText } from './inline.js';
import { barePath, safeUrl } from './util.js';

const DELIM = /^(-{4,}|\.{4,}|={4,}|\*{4,}|_{4,}|\+{4,}|\/{4,}|--|\|={3,})$/;
const SECTION = /^(={1,6})[ \t]+(\S.*)$/;
const ATTR_ENTRY = /^:(!?[\w][\w-]*!?):(?:[ \t]+(.*))?$/;
const ANCHOR = /^\[\[([\w:.-]+)(?:,[^\]]*)?\]\]$/;
const ATTRS = /^\[([^[\]].*)?\]$/;
const BLOCK_TITLE = /^\.([^.\s].*)$/;
const HARD_BREAK = /[ \t]\+$/;
/**
 * Lines of one paragraph, cell or list item as its text, in one pass: a line ending in " +" (AsciiDoc's
 * hard line break) joins the next with a "\n", any other line with a space. `dropLast` drops a last " +".
 */
function joinLines(ls, dropLast = false) {
  let out = '';
  for (let i = 0; i < ls.length; i++) {
    const last = i === ls.length - 1;
    const hard = HARD_BREAK.test(ls[i]);
    out += (hard && (!last || dropLast) ? ls[i].replace(HARD_BREAK, '') : ls[i]).trim() + (last ? '' : hard ? '\n' : ' ');
  }
  return out;
}
const ADMONITION = /^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):[ \t]+(.*)$/s;
const ITEM = /^[ \t]*(\*{1,5}|-|\.{1,5}|\d+\.)[ \t]+(\S.*)$/;
const MACRO_START = /^([a-z][\w-]*)::/;
const LINE_END = /[\n\r\u2028\u2029]/;

/**
 * A block macro line, as /^([a-z][\w-]*)::(\S*?)\[(.*)\]$/ matches it, in one pass: its target the
 * non-space characters up to the first [, its words the rest up to the line's last character, a ].
 * (The regex, given a line of many [ and no ] at its end, tried each [ and read on to the end.)
 */
function macroOf(l) {
  const m = MACRO_START.exec(l);
  if (!m) return null;
  let b = m[0].length;
  while (b < l.length && l[b] !== '[' && !/\s/.test(l[b])) b++;
  if (l[b] !== '[' || b > l.length - 2 || l.at(-1) !== ']') return null;
  const words = l.slice(b + 1, -1);
  return LINE_END.test(words) ? null : [l, m[1], l.slice(m[0].length, b), words];
}
const DESCRIPTION = /\S(?::{2,4}|;;)(?:[ \t]|$)/;
const STYLES = new Set(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION']);
const BUILTIN = { empty: '', sp: ' ', nbsp: '\u00a0', amp: '&', lt: '<', gt: '>', plus: '+' };
const REF = /\\?\{([\w-]+)\}/g;
/** The longest an attribute's value is kept, its references replaced: past it the value is cut, with a notice. */
export const MAX_ATTRIBUTE = 65_536;
/** The most columns a table's [cols] may name; past it the table takes its first line's columns. */
export const MAX_COLUMNS = 1024;

const text = (value) => ({ type: 'text', value });
// A line without its trailing spaces and tabs, as l.replace(/[ \t]+$/, '') but in one pass: the
// regex tried each place in a long run of spaces and read on to the run's end from there.
const trimTail = (l) => {
  let end = l.length;
  while (end > 0 && (l[end - 1] === ' ' || l[end - 1] === '\t')) end--;
  return end === l.length ? l : l.slice(0, end);
};
const blank = (l) => /^[ \t]*$/.test(l);
const comment = (l) => /^\/\/(?!\/\/)/.test(l);

/* ── inline ── */

// A word character. The edge before a macro name (MACRO_EDGE) is one too: it stands just before the
// name's first letter, so every mark, role and code span reads the characters around it as main did.
const WORD = /[\p{L}\p{N}_\u0001]/u;
// A single (constrained) mark opens after none of these, as in Asciidoctor and as toAsciiDoc writes it:
// a word character, or ; : } (so a:*b* stays as written; a mark there is written double, a:**b**).
const NO_OPEN = /[\p{L}\p{N}_;:}]/u;
const XREF = /<<([\w:.#/-]+)(?:,[ \t]*([^>]*?))?>>/y;
const MACRO_NAME = /(link|mailto|xref):/y;
const MACRO_LINK = /(link|mailto|xref):([^\s[\]]+)\[((?:\\[\s\S]|[^\]\\])*)\]/y;
const BARE_URL = /(?:https?|ftp|irc):\/\/[^\s[\]<>\u0001]*[^\s[\]<>.,;:!?)'"\u0001]/y;
// What a {empty} just before link:, mailto: or xref: is read as in a run: no character of the text, and
// the one place the macro after it opens though a word comes before (toAsciiDoc writes a link just after
// a word as a{empty}link:u[w]; Asciidoctor, which replaces {empty} before it reads macros, reads the
// link there too). A doc's own blink:x[y] still opens no macro.
const MACRO_EDGE = '\u0001';
const EDGE_BEFORE = /(?<!\\)\{empty\}(?=(?:link|mailto|xref):)/g;
const BRACKET = /\[((?:\\[\s\S]|[^\]\\])*)\]/y;
// The two roles toAsciiDoc writes on a # mark: [.underline]#u# and [.line-through]#s#.
const ROLE = /\[\.(underline|line-through)\](?=#)/y;
// A numeric character reference, in the forms Asciidoctor passes to the page as one: &#43; (what
// toAsciiDoc writes for a line's closing " +"), &#8212;, &#x2014;.
const CHAR_REF = /&#(?:(\d{2,6})|x([\da-fA-F]{2,5}));/y;
// A macro name or address a backslash keeps as text: \link:x[y], \https://x[y].
const ESCAPED_MACRO = /\\((?:link|mailto|xref|image|icon|footnote|footnoteref|kbd|btn|menu|pass|stem|latexmath|asciimath|anchor|indexterm2?|https?|ftp|irc|file):)/y;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') last.value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}

// A link's target as an address: xref:other.adoc and other bare paths as ./other.adoc, else as written.
function address(kind, target) {
  const t = kind === 'mailto' ? `mailto:${target}` : target;
  if (kind === 'xref' && !/^(?:#|\.{1,2}\/|\/)/.test(t)) return safeUrl(`./${t}`);
  return safeUrl(t) ?? (barePath(t) ? safeUrl(`./${t}`) : null);
}

function link(href, words, fallback, meter, depth) {
  // Words holding = come in double quotes, a \" inside them a quote.
  const quoted = words.includes('=') ? /^"([\s\S]*)"$/.exec(words.trim()) : null;
  const label = (quoted ? quoted[1].replace(/\\"/g, '"') : words.replace(/\^$/, '')).trim();
  // A link holds no link: an address or macro in its words is their text (toAsciiDoc writes a link
  // whose words are its address as link:https://x[https://x]).
  const children = label ? asciidocInline(label, meter, depth + 1, true) : [text(fallback)];
  return href === null ? children : [{ type: 'link', href, children }];
}

// A run's words with no macro edge in them: the edge is no character of the text, so what is copied out
// of a run whole (code as written, a run past the work budget or the depth) holds none.
const bare = (s) => (s.includes(MACRO_EDGE) ? s.replaceAll(MACRO_EDGE, '') : s);

// Code's literal forms: `++code++`, `+code+` and `pass:c[code]` hold the code as written.
const literal = (raw) => {
  const inner = bare(raw);
  const pass = /^pass:c?\[([\s\S]*)\]$/.exec(inner);
  return pass ? pass[1].replace(/\\\]/g, ']') : inner.replace(/^(\+\+?)([\s\S]+)\1$/, '$2');
};

/**
 * Where, in `s`, each construct that needs a closer can find one, each found in one pass over `s`,
 * so an opener never walks the rest of the run looking for its closer:
 * - closer(c, from): the first `c` at `from` or after that can close a mark (`*`, `_` or a
 *   backtick: no space before it and no word character after it), else -1;
 * - closes(k): whether a `]` no backslash escapes comes at `k` or after;
 * - next(ch, from): indexOf, its answer kept while `from` only grows;
 * - targetEnd(t): where a link macro's target from `t` ends (a space, `[` or `]`);
 * - passEnd(from): the first `]` at `from` or after with no backslash just before it (where
 *   Asciidoctor ends a pass:[…] macro, counting no pairs: its \] is always an escaped ]), else -1;
 * - slashes(from): the end of the run of backslashes at `from`, kept while `from` stays the same.
 * Each answer for a `from` that only grows (the run is read left to right) costs, in all, one pass.
 */
function closers(s) {
  const lists = new Map();
  const at = new Map();
  let lastClose = -2;
  const found = new Map();
  let target = -1;
  let pass = -1;
  let slash = { from: -1, end: -1 };
  return {
    closer(c, from) {
      if (!lists.has(c)) {
        const list = [];
        for (let j = s.indexOf(c); j !== -1; j = s.indexOf(c, j + 1)) if (j > 0 && !/\s/.test(s[j - 1]) && !WORD.test(s[j + 1] ?? '')) list.push(j);
        lists.set(c, list);
        at.set(c, 0);
      }
      const list = lists.get(c);
      let k = at.get(c);
      while (k < list.length && list[k] < from) k++;
      at.set(c, k);
      return k < list.length ? list[k] : -1;
    },
    closes(k) {
      if (lastClose === -2) {
        lastClose = -1;
        for (let j = 0, run = 0; j < s.length; j++) {
          if (s[j] === ']' && run % 2 === 0) lastClose = j;
          run = s[j] === '\\' ? run + 1 : 0;
        }
      }
      return lastClose >= k;
    },
    next(ch, from) {
      const k = found.get(ch);
      if (k !== undefined && (k === -1 || k >= from) && found.get(`${ch}from`) <= from) return k;
      const j = s.indexOf(ch, from);
      found.set(ch, j);
      found.set(`${ch}from`, from);
      return j;
    },
    targetEnd(t) {
      if (target < t) target = t;
      while (target < s.length && !/[\s[\]]/.test(s[target])) target++;
      return target;
    },
    passEnd(from) {
      if (pass < from) pass = from;
      while (pass < s.length && !(s[pass] === ']' && s[pass - 1] !== '\\')) pass++;
      return pass < s.length ? pass : -1;
    },
    slashes(from) {
      if (slash.from !== from) slash = { from, end: from };
      while (s[slash.end] === '\\') slash.end++;
      return slash.end;
    },
  };
}

/**
 * The code span whose backticks open at `s[i]`, when the code is a passthrough, `++code++` or
 * `pass:c[code]`, read to its own end before the backticks are looked for: { end, value }, `end`
 * the index after its closing backticks; else null. `prev` is the character before `i`. Backslashes
 * after a pass:c[…] (where toAsciiDoc puts a code's last ones, as pass:c[…] cannot end in one) are
 * the code's too.
 */
function passthrough(s, i, prev, find) {
  const width = s[i + 1] === '`' ? 2 : 1;
  const from = i + width;
  // A single backtick opens only away from a word and before a non-space.
  if (width === 1 && WORD.test(prev)) return null;
  let end = -1;
  let tail = '';
  if (s.startsWith('++', from)) {
    const k = find.next('++', from + 2);
    end = k === -1 ? -1 : k + 2;
  } else if (s.startsWith('pass:[', from) || s.startsWith('pass:c[', from)) {
    const open = s.indexOf('[', from);
    const k = s[open + 1] === ']' ? open + 1 : find.passEnd(open + 2);
    end = k === -1 ? -1 : find.slashes(k + 1);
    tail = s.slice(k + 1, end);
  }
  if (end === -1 || !s.startsWith('`'.repeat(width), end)) return null;
  // A single backtick closes only away from a word.
  if (width === 1 && WORD.test(s[end + 1] ?? '')) return null;
  return { end: end + width, value: literal(s.slice(from, end - tail.length)) + tail };
}

/**
 * One run of AsciiDoc text, attributes already replaced, as inline nodes. `meter` is the import's
 * (import-work.js): each run is charged its length, and past the budget a run is its text as written.
 * Marks and link words nested past validate's MAX_DEPTH are their text. In a link's words (`linked`)
 * an xref, link macro or bare address is its text, as a link holds no link.
 */
export function asciidocInline(s, meter = null, depth = 0, linked = false) {
  if ((meter && !meter.spend(s.length + 1)) || depth >= MAX_DEPTH) return s ? [text(bare(s))] : [];
  const find = closers(s);
  const out = [];
  let plain = '';
  const flush = () => {
    if (plain) out.push(text(plain));
    plain = '';
  };
  const put = (nodes) => {
    flush();
    for (const n of nodes) out.push(n);
  };
  const at = (re, i) => ((re.lastIndex = i), re.exec(s));
  // The [.underline]# and [.line-through]# spans open in this run, innermost last: where each began in
  // `out`, its opener, node type, the width of its # run and where its words start.
  const roles = [];
  let slashEnd = -1;
  for (let i = 0; i < s.length;) {
    const c = s[i];
    const prev = i > 0 ? s[i - 1] : ' ';
    if (c === MACRO_EDGE) {
      flush();
      i++;
      continue;
    }
    // A character reference after a run of backslashes: the last one escapes it, so it stays as
    // written, and the others are the text's own, as Asciidoctor reads them (toAsciiDoc writes one
    // more before a doc's own &#43;). The run's end is found once, however many of its backslashes
    // are read here.
    if (c === '\\' && i >= slashEnd) {
      slashEnd = i;
      while (s[slashEnd] === '\\') slashEnd++;
    }
    const kept = c === '\\' ? at(CHAR_REF, slashEnd) : null;
    if (kept) {
      plain += '\\'.repeat(slashEnd - i - 1) + kept[0];
      i = slashEnd + kept[0].length;
      continue;
    }
    if (c === '\\' && /[*_`<#+\\[\]~^&]/.test(s[i + 1] ?? '')) {
      plain += s[i + 1];
      i += 2;
      continue;
    }
    const escaped = c === '\\' ? at(ESCAPED_MACRO, i) : null;
    if (escaped || (c === '\\' && s.startsWith('((', i + 1))) {
      const kept = escaped ? escaped[1] : '((';
      plain += kept;
      i += 1 + kept.length;
      continue;
    }
    // An xref's >> is at the first > after it (its words hold none), so with none there it is no xref.
    const gt = !linked && c === '<' && s[i + 1] === '<' ? find.next('>', i + 2) : -1;
    const x = gt !== -1 && s[gt + 1] === '>' ? at(XREF, i) : null;
    if (x) {
      const id = x[1].replace(/^#/, '');
      const href = /\.adoc(?:#|$)/.test(id) ? address('xref', id) : safeUrl(`#${id}`);
      put(link(href, x[2] ?? '', id, meter, depth + roles.length));
      i += x[0].length;
      continue;
    }
    // A link macro's target runs to its [, and its words to a ] no backslash escapes: without both it is no macro.
    const name = linked || (WORD.test(prev) && prev !== MACRO_EDGE) ? null : at(MACRO_NAME, i);
    const t = name ? i + name[0].length : -1;
    const open = name ? find.targetEnd(t) : -1;
    const m = open > t && s[open] === '[' && find.closes(open) ? at(MACRO_LINK, i) : null;
    if (m) {
      // A macro edge in its target (a doc's own link: whose target runs on into a link of ours) is no
      // character of it, as {empty} is none: the target as main read it.
      const target = m[2].includes(MACRO_EDGE) ? m[2].replaceAll(MACRO_EDGE, '') : m[2];
      put(link(address(m[1], target), m[3], target, meter, depth + roles.length));
      i += m[0].length;
      continue;
    }
    const url = linked || WORD.test(prev) || name ? null : at(BARE_URL, i);
    if (url) {
      const end = i + url[0].length;
      const words = s[end] === '[' && find.closes(end) ? at(BRACKET, end) : null;
      put(link(safeUrl(url[0]), words?.[1] ?? '', url[0], meter, depth + roles.length));
      i = end + (words ? words[0].length : 0);
      continue;
    }
    // Code in a literal form, `++code++` or `pass:c[code]`: the passthrough is read first, as
    // Asciidoctor reads it, so a backtick inside the code does not end it.
    const lit = c === '`' ? passthrough(s, i, prev, find) : null;
    if (lit) {
      put([{ type: 'code', value: lit.value }]);
      i = lit.end;
      continue;
    }
    // [.underline]#u# and [.line-through]#s#: their words are read in this same pass, so code, a link
    // or a role span inside one is read whole first, and the innermost open span closes first. ## opens
    // anywhere and closes at the next ## after its words; a single # opens away from a word, before a
    // non-space, and closes after a non-space, before no word and no other #. One with no closer is text.
    const role = c === '[' && depth + roles.length + 1 < MAX_DEPTH ? at(ROLE, i) : null;
    const width = role && s[i + role[0].length + 1] === '#' ? 2 : 1;
    if (role && (width === 2 || (!NO_OPEN.test(prev) && s[i + role[0].length + 1] && !/\s/.test(s[i + role[0].length + 1])))) {
      flush();
      const from = i + role[0].length + width;
      roles.push({ start: out.length, open: s.slice(i, from), type: role[1] === 'underline' ? 'underline' : 'strikethrough', width, from });
      i = from;
      continue;
    }
    const top = c === '#' ? roles.at(-1) : undefined;
    if (top && i > top.from && (top.width === 2 ? s[i + 1] === '#' : !/\s/.test(prev) && !WORD.test(s[i + 1] ?? '') && s[i + 1] !== '#')) {
      flush();
      const children = merge(out.splice(top.start));
      roles.pop();
      out.push({ type: top.type, children });
      i += top.width;
      continue;
    }
    if (c === '*' || c === '_' || c === '`') {
      const type = c === '*' ? 'strong' : c === '_' ? 'em' : 'code';
      const pair = s[i + 1] === c ? s.indexOf(c + c, i + 2) : -1;
      let j = -1;
      let width = 1;
      if (pair > i + 2) [j, width] = [pair, 2];
      else if (!NO_OPEN.test(prev) && s[i + 1] && !/\s/.test(s[i + 1])) j = find.closer(c, i + 1);
      if (j > i + width) {
        const inner = s.slice(i + width, j);
        put(type === 'code' ? [{ type: 'code', value: literal(inner) }] : [{ type, children: asciidocInline(inner, meter, depth + roles.length + 1, linked) }]);
        i = j + width;
        continue;
      }
    }
    // A character reference is its character; a control character (C0, DEL or C1) or a lone surrogate stays as written.
    const ref = c === '&' ? at(CHAR_REF, i) : null;
    const code = ref ? (ref[1] ? Number(ref[1]) : parseInt(ref[2], 16)) : 0;
    if (code >= 0x20 && (code < 0x7f || code > 0x9f) && (code < 0xd800 || code > 0xdfff)) {
      plain += String.fromCodePoint(code);
      i += ref[0].length;
      continue;
    }
    plain += c;
    i += 1;
  }
  flush();
  if (!roles.length) return merge(out);
  // Each span left open is its opener as written, in its place.
  const all = [];
  let k = 0;
  for (const r of roles) {
    while (k < r.start) all.push(out[k++]);
    all.push(text(r.open));
  }
  while (k < out.length) all.push(out[k++]);
  return merge(all);
}

/* ── blocks ── */

/** `[source,java]`, `[#id.role]`, `[cols="1,2",options="header"]` as { style, id, options, pos, named }. */
function parseAttrs(body) {
  const parts = [];
  const re = /\s*(?:([\w-]+)=)?(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([^,]*))\s*(?:,|$)/y;
  for (let k = 0; k < body.length;) {
    re.lastIndex = k;
    const m = re.exec(body);
    if (!m || m[0] === '') break;
    parts.push({ key: m[1], value: m[2] ?? m[3] ?? (m[4] ?? '').trim() });
    k = re.lastIndex;
  }
  const out = { style: '', id: '', options: new Set(), pos: [], named: {} };
  parts.forEach((p, k) => {
    if (p.key) out.named[p.key] = p.value;
    else out.pos.push(p.value);
    if (k === 0 && !p.key) {
      const short = /^([\w-]*)((?:[#.%][\w:-]+)*)$/.exec(p.value);
      if (!short) return;
      out.style = short[1];
      for (const [, mark, name] of short[2].matchAll(/([#.%])([\w:-]+)/g)) {
        if (mark === '#') out.id = name;
        if (mark === '%') out.options.add(name);
      }
    }
  });
  for (const o of (out.named.options ?? out.named.opts ?? '').split(',')) if (o.trim()) out.options.add(o.trim());
  if (out.named.id) out.id = out.named.id;
  return out;
}

/** The number of columns a [cols] value names: "1,2,3" is 3, "3*" is 3, "2*,1" is 3. */
function colsOf(spec) {
  let n = 0;
  for (const part of spec.split(/[,;]/)) {
    const times = /^\s*(\d+)\*/.exec(part);
    n += times ? Number(times[1]) : 1;
  }
  return n;
}

/**
 * An AsciiDoc file's text as { doc, notices }: the doc { title?, meta?, blocks } and one notice
 * { code: 'asciidoc_kept_as_text', kind, path, line, fix } for each kind of thing it kept as words.
 * `limits` are readMarkdown's (merged over IMPORT_WORK): the import's work is counted on one meter
 * (import-work.js), and from the block where it passes the budget the rest of the text is one
 * paragraph of plain text with one { code: 'import_work_spent', rule: 'budget', path, line, lines } notice.
 */
export function fromAsciiDoc(adoc, limits) {
  const meter = meterFor(limits);
  const lines = (typeof adoc === 'string' ? adoc : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').map(trimTail);
  // Where each line starts in the text, so a step is charged the bytes of the lines it read.
  const offset = [0];
  for (const l of lines) offset.push(offset.at(-1) + l.length + 1);
  const attrs = new Map();
  // A Map, so an entry named __proto__ or constructor is kept as its own key, not set on Object.prototype.
  const meta = new Map();
  const notices = [];
  const kinds = new Set();
  const ids = new Set();
  const top = [];
  let title;

  // Every delimiter line's index, by its text, so finding a block's closer costs a binary search.
  const delims = new Map();
  lines.forEach((l, k) => {
    if (!DELIM.test(l)) return;
    if (!delims.has(l)) delims.set(l, []);
    delims.get(l).push(k);
  });
  const closer = (l, i, to) => {
    const ks = delims.get(l) ?? [];
    let [lo, hi] = [0, ks.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ks[mid] > i) hi = mid;
      else lo = mid + 1;
    }
    return lo < ks.length && ks[lo] < to ? ks[lo] : -1;
  };

  // `s` with each {name} replaced. Each value pasted is charged its length on the meter, and past
  // the budget a reference stays as written; past `cap` characters nothing more is pasted, and
  // the text is cut at `cap` (subs.cut says so). So no run of references fills memory.
  const subs = (s, cap = Infinity) => {
    let size = s.length;
    subs.cut = false;
    const out = s.replace(REF, (all, name) => {
      if (all[0] === '\\') return all.slice(1);
      const value = attrs.has(name) ? attrs.get(name) : Object.hasOwn(BUILTIN, name) ? BUILTIN[name] : null;
      if (value === null) return all;
      if (size >= cap) {
        subs.cut = true;
        return '';
      }
      if (!meter.spend(value.length)) return all;
      size += value.length - all.length;
      return value;
    });
    if (out.length <= cap) return out;
    subs.cut = true;
    return out.slice(0, cap);
  };
  // A {empty} just before a macro name is its edge, unless the doc gives empty a value of its own.
  const edges = (s) => (attrs.has('empty') ? s : s.replace(EDGE_BEFORE, MACRO_EDGE));
  const inline = (s) => asciidocInline(subs(edges(s)), meter);
  const kept = (kind, i, fix) => {
    if (kinds.has(kind)) return;
    kinds.add(kind);
    notices.push({ code: 'asciidoc_kept_as_text', kind, path: `/blocks/${top.length}`, line: i + 1, fix });
  };
  const useId = (id) => {
    if (!id || ids.has(id)) return {};
    ids.add(id);
    return { id };
  };
  const entry = (l, i) => {
    const m = ATTR_ENTRY.exec(l);
    if (!m) return false;
    const unset = m[1].startsWith('!') || m[1].endsWith('!');
    const name = m[1].replace(/!/g, '');
    if (unset) {
      attrs.delete(name);
      meta.delete(name);
    } else {
      const value = subs(m[2] ?? '', MAX_ATTRIBUTE);
      if (subs.cut) kept('attribute value', i, 'an attribute value past 65,536 characters (MAX_ATTRIBUTE) is cut there');
      attrs.set(name, value);
      meta.set(name, value);
    }
    return true;
  };
  const isItem = (l) => ITEM.test(l) && !DELIM.test(l.trim());
  // Whether a line ends the paragraph before it.
  const ends = (l) => blank(l) || DELIM.test(l) || ANCHOR.test(l) || ATTRS.test(l) || SECTION.test(l) || macroOf(l) !== null || ATTR_ENTRY.test(l) || isItem(l) || l === "'''";

  // The header: a = Title, attribute entries and an author line, up to the first blank line.
  let i = 0;
  while (i < lines.length && (blank(lines[i]) || comment(lines[i]) || entry(lines[i], i))) i++;
  const head = SECTION.exec(lines[i] ?? '');
  if (head && head[1] === '=') {
    title = subs(head[2]).trim();
    const implicit = [];
    for (i++; i < lines.length && !blank(lines[i]); i++) if (!comment(lines[i]) && !entry(lines[i], i)) implicit.push(lines[i]);
    if (implicit[0] && !attrs.has('author')) meta.set('author', subs(implicit[0]).replace(/<[^>]*>/g, '').replace(/;.*$/, '').trim());
  }

  /**
   * Lines [from, to) as blocks pushed to `out`; `d` how far inside other blocks they are, so a
   * file of blocks nested without end keeps its inner ones as words well inside validate's MAX_DEPTH.
   */
  function read(from, to, out, d) {
    for (let k = from; k < to;) {
      if (meter.over) return spent(k, to, out);
      const before = out.length;
      const next = step(k, to, out, d, { style: '', id: '', options: new Set(), pos: [], named: {} });
      meter.spend(offset[next] - offset[k]);
      // The block that passed the budget kept the rest of its words as text: the notice starts there.
      if (meter.over && !cut && k < counted) notices.push((cut = budgetNotice(meter, d > 0 ? `/blocks/${top.length}` : out.length > before ? `/blocks/${before}` : '/blocks', k + 1, counted - k)));
      k = next;
    }
  }

  // Past the budget: lines [k, to) as one paragraph of plain text, and the one notice, at the first cut.
  let cut = null;
  // A final newline adds no line to the notice; a cut that keeps no words is the doc's.
  const counted = lines.at(-1) === '' ? lines.length - 1 : lines.length;
  function spent(k, to, out) {
    const words = lines.slice(k, to).join(' ').replace(/\s+/g, ' ').trim();
    if (!cut && k < counted) notices.push((cut = budgetNotice(meter, words ? `/blocks/${top.length}` : '/blocks', k + 1, counted - k)));
    if (words) out.push({ type: 'paragraph', content: [text(words)] });
  }

  /** The block at lines[i] (after the attribute lines before it) pushed to `out`; the index after it. */
  function step(i, to, out, d, pend) {
    if (blank(lines[i]) || comment(lines[i]) || entry(lines[i], i) || lines[i] === '<<<') return i + 1;
    // Anchor, block title and attribute lines gather onto the block after them.
    for (; i < to; i++) {
      const l = lines[i];
      const anchor = ANCHOR.exec(l);
      const bt = BLOCK_TITLE.exec(l);
      const al = ATTRS.exec(l);
      if (anchor) pend = { ...pend, id: anchor[1] };
      else if (bt) pend = { ...pend, title: bt[1] };
      else if (al) {
        const a = parseAttrs(al[1] ?? '');
        const options = new Set(pend.options);
        for (const o of a.options) options.add(o);
        pend = { ...pend, ...a, id: a.id || pend.id, title: pend.title, options, named: { ...pend.named, ...a.named } };
      } else break;
    }
    // Attribute lines with no block after them (end of the text, or a blank line) are dropped.
    if (i >= to || blank(lines[i])) return i;
    const line = lines[i];
    const own = (b) => out.push({ ...b, ...useId(pend.id) });
    const titled = () => {
      if (pend.title) out.push({ type: 'paragraph', content: [{ type: 'strong', children: inline(pend.title) }] });
    };
    const sec = SECTION.exec(line);
    if (sec) {
      const words = subs(edges(sec[2]));
      const inner = /^\[\[([\w:.-]+)\]\][ \t]*(.*)$/.exec(words);
      const level = sec[1].length;
      if (inner && !pend.id) pend = { ...pend, id: inner[1] };
      own({ type: 'heading', level, content: asciidocInline((inner ? inner[2] : words).trim(), meter) });
      return i + 1;
    }
    if (line === "'''") {
      own({ type: 'divider' });
      return i + 1;
    }
    const style = pend.style;
    const lang = style === 'source' || (pend.pos[0] === '' && pend.pos.length > 1) ? (pend.pos[1] ?? '').trim() : '';
    if (DELIM.test(line)) {
      const end = closer(line, i, to);
      if (end !== -1) {
        const body = lines.slice(i + 1, end);
        const c = line[0];
        if (c === '/') return end + 1;
        if ((c === '-' && line !== '--') || c === '.') {
          titled();
          own({ type: 'code', value: body.join('\n'), ...(lang && c === '-' ? { lang } : {}) });
          return end + 1;
        }
        if (c === '|') {
          // A table its cells (padded rows too) are past the budget for is not built: its lines are plain text.
          const t = table(i + 1, end, pend);
          if (!t) return i;
          titled();
          own(t);
          return end + 1;
        }
        const up = style.toUpperCase();
        if (d > 40) {
          kept('nesting', i, 'blocks nested this deep keep their words');
          own({ type: 'paragraph', content: [text(body.join(' ').trim() || line)] });
          return end + 1;
        }
        if (STYLES.has(up) && (c === '=' || line === '--')) {
          const inner = [];
          read(i + 1, end, inner, d + 1);
          const lead = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
          own({ type: 'callout', tone: toneOf(up), ...(pend.title ? { title: inlineText(inline(pend.title)) } : {}), content: lead, ...(inner.length ? { slots: { body: inner } } : {}) });
          return end + 1;
        }
        // A quote block, as toAsciiDoc writes a blockquote: its paragraphs the quote, a line apart, and
        // [quote, name, title] its cite; any other block in it follows the quote.
        if (c === '_') {
          const inner = [];
          read(i + 1, end, inner, d + 1);
          const said = [];
          for (const b of inner) {
            if (b.type !== 'paragraph') continue;
            for (const n of said.length ? [text('\n'), ...b.content] : b.content) {
              const last = said.at(-1);
              if (n.type === 'text' && !n.marks && last?.type === 'text' && !last.marks) said[said.length - 1] = text(last.value + n.value);
              else said.push(n);
            }
          }
          const quoted = style === 'quote' || style === 'verse';
          const by = quoted ? [pend.named.attribution ?? pend.pos[1], pend.named.citetitle ?? pend.pos[2]] : [];
          const cite = by.map((v) => subs((v ?? '').replace(/\\(["\]])/g, '$1')).trim()).filter(Boolean).join(', ');
          titled();
          if (said.length || cite) own({ type: 'blockquote', content: said, ...(cite ? { cite } : {}) });
          for (const b of inner) if (b.type !== 'paragraph') out.push(b);
          return end + 1;
        }
        // An example, sidebar, passthrough or open block: its blocks in its place.
        const kind = { '=': 'example block', '*': 'sidebar block', '+': 'passthrough block' }[c];
        if (kind) kept(kind, i, 'the block around these lines has no doc form; they are kept in its place');
        titled();
        read(i + 1, end, out, d + 1);
        return end + 1;
      }
    }
    const macro = macroOf(line);
    if (macro && macro[1] === 'image') {
      const a = parseAttrs(macro[3]);
      const raw = subs(macro[2]);
      const src = safeUrl(raw) ?? (barePath(raw) ? raw : null);
      const alt = (a.named.alt ?? a.pos[0] ?? pend.title ?? '').replace(/\\(["\]])/g, '$1');
      const size = {};
      for (const [key, k] of [['width', 1], ['height', 2]]) {
        const v = (a.named[key] ?? a.pos[k] ?? '').trim();
        if (/^\d{1,6}$/.test(v)) size[key] = Number(v);
        else if (v) size[key] = v;
      }
      if (src !== null) {
        own({ type: 'image', src, ...(alt ? { alt: subs(alt) } : {}), ...size });
        return i + 1;
      }
    }
    if (macro || (DESCRIPTION.test(line) && !isItem(line) && !ADMONITION.test(line))) {
      const kind = macro ? `${macro[1]}::` : 'description list';
      kept(kind, i, macro ? `${kind} has no doc form; its line is kept as words` : 'term:: lines have no doc form; they are kept as words');
      own({ type: 'paragraph', content: [text(subs(line.trim()))] });
      return i + 1;
    }
    if (isItem(line)) {
      titled();
      return list(i, to, out, pend, d);
    }
    if (/^[ \t]/.test(line) || style === 'literal' || style === 'source' || lang) {
      let k = i;
      while (k < to && !blank(lines[k])) k++;
      const body = lines.slice(i, k);
      const cut = body.reduce((n, l) => Math.min(n, /^[ \t]*/.exec(l)[0].length), Infinity);
      titled();
      own({ type: 'code', value: body.map((l) => l.slice(cut)).join('\n'), ...(lang ? { lang } : {}) });
      return k;
    }
    // A paragraph: an admonition one is a callout.
    const words = [line];
    let k = i + 1;
    for (; k < to && !ends(lines[k]); k++) if (!comment(lines[k])) words.push(lines[k]);
    const joined = joinLines(words, true);
    const adm = ADMONITION.exec(joined);
    const tone = adm ? adm[1] : STYLES.has(style.toUpperCase()) ? style.toUpperCase() : '';
    if (tone) {
      own({ type: 'callout', tone: toneOf(tone), ...(pend.title ? { title: inlineText(inline(pend.title)) } : {}), content: inline(adm ? adm[2] : joined) });
      return k;
    }
    titled();
    own({ type: 'paragraph', content: inline(joined) });
    return k;
  }

  /** The |=== table between lines (from, to) as a table block, or null when its cells pass the budget. */
  function table(from, to, pend) {
    const cells = [];
    const firstLine = [];
    // seen: 0 before the first line of cells, 1 right after it, 2 after the line after it.
    let seen = 0;
    let headBlank = false;
    for (let k = from; k < to; k++) {
      const l = lines[k];
      if (seen === 1) [seen, headBlank] = [2, blank(l)];
      if (blank(l)) continue;
      const parts = l.split(/(?<!\\)\|/).map((p) => p.replace(/\\\|/g, '|'));
      // Text before a line's first | goes on the cell before, unless it is a cell's style (a|, 2+|).
      const lead = parts.shift().trim();
      if (lead && !/^[\d.+*<^>]*[adehlmsv]?$/.test(lead) && cells.length) cells.at(-1).push(lead);
      for (const p of parts) cells.push([p.trim()]);
      if (seen === 0 && parts.length) {
        for (const p of parts) firstLine.push(p);
        seen = 1;
      }
    }
    const named = pend.named.cols ? colsOf(pend.named.cols) : 0;
    const n = named > 0 && named <= MAX_COLUMNS ? named : Math.max(firstLine.length, 1);
    // Every cell the rows will hold, the padding of the last one too, is charged before they are built.
    if (!meter.spend(Math.ceil(cells.length / n) * n * CELL_WORK)) return null;
    const asCell = (c) => inline(joinLines(c).trim());
    const rows = [];
    for (let k = 0; k < cells.length; k += n) {
      const row = cells.slice(k, k + n).map(asCell);
      while (row.length < n) row.push([]);
      rows.push(row);
    }
    const hasHead = !pend.options.has('noheader') && (pend.options.has('header') || (headBlank && firstLine.length === n)) && rows.length > 0;
    return { type: 'table', ...(hasHead ? { head: rows.shift() } : {}), rows };
  }

  /** The list that starts at lines[i] pushed to `out`; the index after it. A `+` line joins the block after it to the item above. */
  function list(i, to, out, pend, d) {
    const items = [];
    const markers = [];
    let k = i;
    while (k < to) {
      const l = lines[k];
      const m = isItem(l) ? ITEM.exec(l) : null;
      if (m) {
        const marker = /^\d/.test(m[1]) ? '.' : m[1];
        let lvl = markers.indexOf(marker);
        if (lvl === -1) {
          markers.push(marker);
          lvl = markers.length - 1;
        } else markers.length = lvl + 1;
        items.push({ lvl, ordered: marker[0] === '.', words: [m[2]], number: /^\d/.test(m[1]) ? Number(m[1].slice(0, -1)) : undefined, blocks: [], children: [] });
        k++;
        continue;
      }
      if (l.trim() === '+' && k + 1 < to && !blank(lines[k + 1]) && !isItem(lines[k + 1])) {
        k = step(k + 1, to, items.at(-1).blocks, d + 1, { style: '', id: '', options: new Set(), pos: [], named: {} });
        continue;
      }
      if (blank(l) || comment(l)) {
        let j = k;
        while (j < to && (blank(lines[j]) || comment(lines[j]))) j++;
        // A comment line among blank ones (//-) ends the list, so the next one is a list of its own.
        const parted = lines.slice(k, j).some(comment) && lines.slice(k, j).some(blank);
        if (!parted && j < to && isItem(lines[j])) {
          k = j;
          continue;
        }
        break;
      }
      if (ends(l)) break;
      items.at(-1).words.push(l.trim());
      k++;
    }
    let at = 0;
    const build = (lvl) => {
      const first = items[at];
      const group = [];
      while (at < items.length && items[at].lvl >= lvl) {
        if (items[at].lvl > lvl && group.length) {
          group.at(-1).children.push(build(items[at].lvl));
          continue;
        }
        group.push(items[at++]);
      }
      const shaped = group.map((it) => (it.blocks.length + it.children.length ? { content: inline(joinLines(it.words)), children: [...it.blocks, ...it.children] } : inline(joinLines(it.words))));
      const start = lvl === 0 ? Number(pend.named.start ?? first.number ?? 1) : first.number ?? 1;
      return { type: 'list', ordered: first.ordered, ...(first.ordered && Number.isSafeInteger(start) && start !== 1 ? { start } : {}), items: shaped };
    };
    out.push({ ...build(0), ...useId(pend.id) });
    return k;
  }

  read(i, lines.length, top, 0);
  const doc = importMeta({ ...(title ? { title } : {}), ...(meta.size ? { meta: Object.fromEntries(meta) } : {}), blocks: top });
  return { doc, notices };
}
