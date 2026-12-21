// SPDX-License-Identifier: Apache-2.0
// toMarkua: a PortableDoc document as Markua, the manuscript markup Leanpub publishes books from.
//   # to ######                 headings; in a book doc (meta.kind "book") a level 1 is a part, {class: part}
//   **b** *i* `c` ~~s~~ ^sup^ ~sub~  [words](address)   marks and links
//   {caption: "…"} ![alt](src)  an image, its figure's caption in the attribute line; a table and code too
//   {title: "a.js"} ```js       code with its language, titled by its file name
//   A> W> T> E> I> B>           a callout: a note an aside, a warning, tip, error or info its blurb, another tone a plain blurb
//   > quote  - item  1. item  * * *  [^n] / [^n]: note
// Doc text goes through esc, the one escape: every character Markua reads as markup ({ } < > [ ] * _ `
// # ~ ^ | \, the & of &amp; and the rest) and a line start that would open a block is led by a backslash,
// and an attribute value is quoted with its " escaped, so no doc text becomes an attribute, a span, a
// character or a block.
// Every address passes safeUrl. Nothing is fetched or read; the same doc writes the same text.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { fromMarkua } from './markua-import.js';
import { MAX_DEPTH, TOO_DEEP, asList, codeSpan, fence, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// What the doc's [n] markers may name, and the notes a marker named: set for one call.
let notes = [];
let used = new Set();

const word = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
/**
 * Text as Markua shows it as written: each character Markua reads as markup led by a backslash (an _
 * inside a word, a lone % and a $ past the start stay as they are; an & only where it opens a named
 * character reference like &amp;, which a reader would decode), and a line start that would open a
 * heading, list, quote, blurb, attribute or break escaped too. `quoted`: one line, its " escaped, for an
 * attribute's "value".
 */
function esc(s, quoted = false) {
  const t = quoted ? str(s).replace(/\s+/g, ' ').trim() : str(s);
  const out = t.replace(/[\\`*{}[\]<>#~^|!"]|_|%(?=%)|(?<=%)%|^\$|&(?=[A-Za-z][A-Za-z\d]{0,31};)/g, (c, i) => {
    if (c === '_') return word(t[i - 1]) && word(t[i + 1]) ? c : '\\_';
    if (c === '"') return quoted ? '\\"' : c;
    if (c === '!') return t[i + 1] === '[' ? '\\!' : c;
    return `\\${c}`;
  });
  if (quoted) return out;
  // A line opening an item (- + 1. 1)), a definition (:), a break (---) or a heading underline (===).
  return out.replace(/(^|\n)([ \t]*)(?:([-+:])(?=[ \t\n-]|$)|(=+)(?=[ \t]*(?:\n|$))|(\d{1,9})([.)])(?=[ \t\n]|$))/g, (m, nl, sp, mark, rule, n, dot) => `${nl}${sp}${n ? `${n}\\${dot}` : `\\${mark ?? rule}`}`);
}
const attr = (key, value) => `${key}: "${esc(value, true)}"`;
const attrs = (pairs) => (pairs.length ? `{${pairs.join(', ')}}` : '');

/** Text with each [n] after a word that names one of the doc's notes as its marker, [^n]. */
function text(s) {
  const parts = str(s).split(/(\[\d+\])/);
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const n = i % 2 ? Number(parts[i].slice(1, -1)) : 0;
    if (n && notes[n - 1] && /[\p{L}\p{N}_\])]/u.test(parts[i - 1].at(-1) ?? '')) {
      used.add(n);
      out += `[^${n}]`;
    } else out += esc(parts[i]);
  }
  return out;
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const tidy = (s) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines trimmed (four leading spaces would make code), a blank one dropped.
const para = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
function effect(open, s, close = open) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return `${s.slice(0, lead)}${open}${core}${close}${s.slice(lead + core.length)}`;
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(str(s)))) : '');

/* ── inline ── */

const urlEsc = (u) => u.replace(/[\s()<>[\]{}"]/g, (c) => encodeURIComponent(c));
// A link's address as written: urlEsc's, then a \ ( ) or an & that opens a character reference (&amp; &#65;
// &#x41;) led by a backslash, since a reader unescapes and decodes a link's address, and a ( or ) after a
// doubled \ would open or close it. An image's address is read as it stands, so it keeps urlEsc alone.
const linkEsc = (u) => urlEsc(u).replace(/[\\()]|&(?=[A-Za-z][A-Za-z\d]{0,31};|#\d{1,7};|#[Xx][\dA-Fa-f]{1,6};)/g, '\\$&');
/** [words](address) for a safe address; else the words alone. */
function link(href, words) {
  const url = safeUrl(str(href).trim());
  const w = esc(oneLine(str(words)));
  if (url === null) return w;
  return `[${w || esc(url)}](${linkEsc(url)})`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: '**', em: '*', s: '~~', sup: '^', sub: '~' };
// Each mark as a bit of the marks already open around a node: one open again inside itself is written once,
// as an em in an em written ** would read back as bold, and a strike in a strike ~~~~ as no strike.
const BIT = { strong: 1, em: 2, s: 4, sup: 8, sub: 16 };
// Code on one line; code of only spaces a space, so the words around it stay apart.
const mono = (v) => (oneLine(str(v)) === '' ? (str(v) === '' ? '' : ' ') : codeSpan(oneLine(str(v))));

function leaf(n, linked, open = 0) {
  let words = leafValue(n);
  let code = false;
  const wraps = [];
  let href;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': wraps.push('strong'); break;
      case 'italic': case 'em': wraps.push('em'); break;
      case 'strike': case 's': case 'strikethrough': wraps.push('s'); break;
      case 'sup': case 'superscript': wraps.push('sup'); break;
      case 'sub': case 'subscript': wraps.push('sub'); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) href = markAttr(m, 'href'); break;
      case 'wikilink': words = markAttr(m, 'alias') || words; break;
      case 'blockref': words = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': words = `#${markAttr(m, 'name')}`; break;
      case 'valueref': words = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  let out = href !== undefined ? link(href, words) : code ? mono(words) : text(words);
  for (const w of wraps) {
    if (open & BIT[w]) continue;
    open |= BIT[w];
    out = effect(MARKS[w], out);
  }
  return out;
}

const EMPHASIS = { strong: 'strong', bold: 'strong', em: 'em', italic: 'em' };
const only = (n, keys) => Object.keys(n).every((k) => keys.includes(k));
/** A bold or italic span with nothing on it but its words, as `strong`/`em`; else ''. */
const spanKind = (n) => (isMap(n) && Object.hasOwn(EMPHASIS, n.type) && Array.isArray(n.children) && only(n, ['type', 'children']) ? EMPHASIS[n.type] : '');
/** A text run marked only bold and/or italic, or only code (marks with nothing on them), as its marks, `em+strong` or `code`; else ''. */
function leafKind(n) {
  if (!isMap(n) || n.type !== 'text' || !only(n, ['type', 'value', 'marks'])) return '';
  const marks = asList(n.marks);
  if (!marks.length) return '';
  const names = [];
  for (const m of marks) {
    const name = typeof m === 'string' ? m : isMap(m) && only(m, ['type']) ? str(m.type) : '';
    if (Object.hasOwn(EMPHASIS, name)) names.push(EMPHASIS[name]);
    else if (name === 'code') names.push('code');
    else return '';
  }
  const set = [...new Set(names)].sort();
  return set.includes('code') && set.length > 1 ? '' : set.join('+');
}
/** An inline code node with nothing on it but its code. */
const codeNode = (n) => isMap(n) && n.type === 'code' && typeof n.value === 'string' && only(n, ['type', 'value']);
/** Marks that write nothing around no words: bold, italic and code. A link, tag, wikilink, blockref or valueref writes words of its own. */
const silentMark = (m) => {
  const name = typeof m === 'string' ? m : isMap(m) && only(m, ['type']) ? str(m.type) : '';
  return Object.hasOwn(EMPHASIS, name) || name === 'code';
};
/** Whether a leaf writes nothing: '', or empty text or code with no marks but silent ones. */
const blankLeaf = (n) =>
  n === '' || (isMap(n) && (n.type === 'text' || codeNode(n)) && only(n, ['type', 'value', 'marks']) && str(n.value) === '' && asList(n.marks).every(silentMark));
// The depth of each child of a span runs joined, by span: children of a deeper span keep theirs.
const kidsAt = new WeakMap();
// What blank decided for each span, kept for one toMarkua call, so a span is looked through once however deep it sits.
let blankSpans = new WeakMap();
/** Whether a node writes nothing: a blank leaf, or a bold/italic span of only such nodes at any depth (to MAX_VALUE_DEPTH). */
function blank(n, depth = 0) {
  if (blankLeaf(n)) return true;
  if (spanKind(n) === '' || depth >= MAX_VALUE_DEPTH) return false;
  let seen = blankSpans.get(n);
  if (seen === undefined) blankSpans.set(n, (seen = n.children.every((c) => blank(c, depth + 1))));
  return seen;
}
/**
 * Adjacent unmarked text runs (and bare strings) as one text node, so esc reads across their edge: an & ending one and amp; opening the next is &amp;.
 * Adjacent bold (or italic) spans, text runs with the same bold/italic marks, and code, as one: written apart, *a**b* reads back as one span
 * holding a literal **, and `a``b` as code holding ``. Only nodes with nothing else on them join; what writes nothing between them is
 * dropped first, and their words join before any is written (parts joined once, so the join stays linear).
 */
function runs(nodes, depths = [], at = []) {
  const out = [];
  // at[i]: the depth of out[i], the shallowest of the nodes joined into it; depths[j] that of nodes[j]. A span
  // joined of spans at different depths keeps each child's own (kidsAt), so a deep one cuts only its own words.
  const shallower = (d) => { at[out.length - 1] = Math.min(at[out.length - 1] ?? d, d); };
  let words = null;
  let wordsAt = Infinity;
  let kind = '';
  let parts = null;
  const flushWords = () => {
    if (words) out.push({ type: 'text', value: words.join('') }), shallower(wordsAt);
    words = null;
    wordsAt = Infinity;
  };
  const flushParts = () => {
    if (parts) out[out.length - 1].value = parts.join('');
    parts = null;
  };
  for (let j = 0; j < nodes.length; j++) {
    const n = nodes[j];
    const d = depths[j] ?? 0;
    if (blank(n)) continue;
    // A node too deep to write (inline cuts it at MAX_VALUE_DEPTH) joins nothing, nor anything it: its words must
    // not ride in on a shallow neighbour's depth.
    if (d + 1 >= MAX_VALUE_DEPTH) {
      flushParts();
      flushWords();
      out.push(n);
      shallower(d);
      kind = '';
      continue;
    }
    if (typeof n === 'string' || (isMap(n) && n.type === 'text' && asList(n.marks).length === 0)) {
      flushParts();
      (words ??= []).push(typeof n === 'string' ? n : leafValue(n));
      wordsAt = Math.min(wordsAt, d);
      kind = '';
      continue;
    }
    flushWords();
    const span = spanKind(n);
    const marked = span ? '' : codeNode(n) ? 'code' : leafKind(n);
    // Code of only spaces is written as a space, not as code, so it joins nothing.
    const now = span ? `span:${span}` : marked === 'code' ? (/\S/.test(codeNode(n) ? n.value : leafValue(n)) ? 'code' : '') : marked ? `leaf:${marked}` : '';
    if (now && now === kind) {
      if (span) {
        const last = out[out.length - 1];
        for (const c of n.children) last.children.push(c), kidsAt.get(last).push(d + 2);
      } else parts.push(codeNode(n) ? n.value : leafValue(n));
      shallower(d);
      continue;
    }
    flushParts();
    if (span) {
      const joinedSpan = { type: n.type, children: [...n.children] };
      kidsAt.set(joinedSpan, n.children.map(() => d + 2));
      out.push(joinedSpan);
    } else if (now) {
      out.push(marked === 'code' ? { type: 'code', value: '' } : { type: 'text', value: '', marks: n.marks });
      parts = [codeNode(n) ? n.value : leafValue(n)];
    } else out.push(n);
    shallower(d);
    kind = now;
  }
  flushParts();
  flushWords();
  return out;
}

const NAMED = /&[A-Za-z][A-Za-z\d]{0,31};/y;
const OPEN_NAME = /&[A-Za-z\d]{0,32}$/;
/**
 * Written inline pieces as one string. A piece that ends in a bare & and the start of a name, which the
 * pieces after it complete into a named reference (a mark that writes nothing between, like underline),
 * gets its & escaped there; nowhere else, so AT&T stays as written. Each seam looks back and ahead a
 * bounded stretch, so the join stays linear.
 */
function joined(pieces) {
  const full = pieces.join('');
  const at = [];
  let seam = 0;
  let last = -1;
  for (let i = 0; i < pieces.length - 1; i++) {
    seam += pieces[i].length;
    const from = Math.max(0, seam - 33);
    const m = OPEN_NAME.exec(full.slice(from, seam));
    if (!m || from + m.index === last) continue;
    const amp = (last = from + m.index);
    NAMED.lastIndex = amp;
    if (!NAMED.test(full)) continue;
    let k = amp;
    while (k > 0 && full[k - 1] === '\\') k--;
    if ((amp - k) % 2 === 0) at.push(amp);
  }
  if (!at.length) return full;
  let out = '';
  let from = 0;
  for (const a of at) {
    out += `${full.slice(from, a)}\\`;
    from = a;
  }
  return out + full.slice(from);
}

// A * or ~ run with a word on its far side flanks it only when the run's own inside edge is a word
// too: CommonMark (which Markua import reads) opens **.a** after x, and ends **a.** before b, as
// neither. That outside word character is written as a character reference instead, punctuation as
// the reader sees it, which reads back as the same character.
const FLANKED = new Set(['*', '~']);
const notWord = /[\s\p{P}\p{S}]/u;
const isWord = (c) => c !== undefined && !notWord.test(c);
const ref = (c) => `&#${c.codePointAt(0)};`;
// What a reader decodes from &#n; as itself (markdown-it's isValidEntityCode): not a control but tab and
// line breaks, a surrogate or a noncharacter, which it reads as U+FFFD. Such a word is left as written.
const refable = (c) => {
  const n = c.codePointAt(0);
  return !(n <= 8 || n === 11 || (n >= 14 && n <= 31) || (n >= 127 && n <= 159) || (n >= 0xd800 && n <= 0xdfff) || (n >= 0xfdd0 && n <= 0xfdef) || (n & 0xfffe) === 0xfffe);
};
/** The code point of s at i, whole (a surrogate pair is one); undefined past its end. */
const pointAt = (s, i) => (i < s.length ? String.fromCodePoint(s.codePointAt(i)) : undefined);
/** The code point of s that ends at i, whole. */
const pointBefore = (s, i) => {
  const lo = s.charCodeAt(i - 1);
  return lo >= 0xdc00 && lo <= 0xdfff && i > 1 ? s.slice(i - 2, i) : s.slice(i - 1, i);
};
/**
 * Written inline pieces with each seam where a mark's run meets a word: the word character beside it
 * as a character reference, so the run opens or ends as written. Each seam reads only its own run
 * of one mark character (as long as the marks nest there) and one character past it, so it stays linear.
 * `inside` an italic or bold, a * run with a word on both sides gets its outside word as a reference too: there
 * it could close the span around it (*** opening italic and bold, ** then ending the italic at a**b**c), not only
 * open or end the run beside it. A word after a closer is left as written when it is its whole piece: its far
 * side is the next run, which a ; before it would keep from closing (***cc**é***b** stays so); a run opening
 * after it gives it its reference from that side.
 */
function flanked(pieces, inside = false) {
  let prev = -1;
  for (let i = 0; i < pieces.length; i++) {
    if (pieces[i] === '') continue;
    if (prev >= 0) {
      const a = pieces[prev];
      const b = pieces[i];
      // A closer ending a: the character before its run.
      const end = a[a.length - 1];
      const first = pointAt(b, 0);
      if (FLANKED.has(end) && isWord(first) && refable(first)) {
        let k = a.length - 1;
        while (k > 0 && a[k - 1] === end) k--;
        // An odd run of \ before the run escapes its first character, a literal * or ~ (punctuation), and
        // what is left of the run is the closer; with nothing left, a ends in text and ends no mark.
        let slashes = k;
        while (slashes > 0 && a[slashes - 1] === '\\') slashes--;
        if ((k - slashes) % 2 === 1) k++;
        if (k > 0 && k < a.length && ((inside && end === '*' && b.length > first.length) || !isWord(pointBefore(a, k)))) pieces[i] = ref(first) + b.slice(first.length);
      }
      // An opener starting b (text writes every * and ~ escaped, so one leading b is a mark): the character after its run.
      const now = pieces[i];
      const start = now[0];
      const last = pointBefore(a, a.length);
      if (FLANKED.has(start) && isWord(last) && refable(last)) {
        let k = 1;
        while (k < now.length && now[k] === start) k++;
        if (k < now.length && ((inside && start === '*') || !isWord(pointAt(now, k)))) pieces[prev] = a.slice(0, -last.length) + ref(last);
      }
    }
    prev = i;
  }
  return pieces;
}

// A span that writes no mark of its own here: underline (Markua has none), or a mark already open around it.
const SPAN_BIT = { strong: BIT.strong, bold: BIT.strong, em: BIT.em, italic: BIT.em, strike: BIT.s, s: BIT.s, strikethrough: BIT.s, underline: 0 };
const transparent = (n, open) =>
  isMap(n) && Array.isArray(n.children) && Object.hasOwn(SPAN_BIT, str(n.type)) && (SPAN_BIT[n.type] === 0 || (open & SPAN_BIT[n.type]) !== 0);
// Whether inline writes struck stretches (struckStretches): 'auto' at the top of a run of inline content, which
// decides by writing it both ways; 'on' and 'off' while it does.
let stretchMode = 'auto';
const STYLE_OF = { bold: 'B', strong: 'B', italic: 'I', em: 'I', strike: 'S', s: 'S', strikethrough: 'S', underline: '' };
/**
 * The words of inline content made only of text runs and bold, italic, strike and underline spans, each
 * character with the bold, italic and strike on it (underline Markua has none), spaces runs of one, the edges
 * trimmed; null for anything else, or past MAX_VALUE_DEPTH. `struck` is set when a strike sits on a word with a
 * bold or italic: only then can struckStretches change what is written. Each node is read once.
 */
function styledWords(nodes, found = { struck: false }, style = '', depth = 0, out = []) {
  if (depth >= MAX_VALUE_DEPTH || !Array.isArray(nodes)) return null;
  for (const n of nodes) {
    if (!isMap(n)) return null;
    let here = style;
    if (n.type === 'text') {
      if (!only(n, ['type', 'value', 'marks']) || typeof n.value !== 'string') return null;
      for (const m of asList(n.marks)) {
        const name = typeof m === 'string' ? m : isMap(m) && only(m, ['type']) ? str(m.type) : '';
        if (!Object.hasOwn(STYLE_OF, name)) return null;
        here += STYLE_OF[name];
      }
      const key = `${here.includes('B') ? 'B' : ''}${here.includes('I') ? 'I' : ''}${here.includes('S') ? 'S' : ''}`;
      if (key.length > 1 && key.includes('S') && /\S/.test(n.value)) found.struck = true;
      for (const ch of n.value) out.push(/\s/.test(ch) ? ' ' : `${ch}${key}`);
    } else if (Object.hasOwn(STYLE_OF, str(n.type)) && n.type !== 'text' && Array.isArray(n.children) && only(n, ['type', 'children'])) {
      if (styledWords(n.children, found, here + STYLE_OF[n.type], depth + 1, out) === null) return null;
    } else return null;
  }
  return out;
}
/** Character keys as one string: each run of spaces one, none at the edges. */
function wordsKey(keys) {
  let out = '';
  let space = false;
  for (const k of keys) {
    if (k === ' ') space = out !== '';
    else (out += `${space ? '| |' : out === '' ? '' : '|'}${k}`), (space = false);
  }
  return out;
}
/** Whether Markua written for inline content reads back as the same words with the same marks. */
function readsBackAs(written, want) {
  let blocks;
  try {
    blocks = fromMarkua(written).doc.blocks;
  } catch {
    return false;
  }
  const got = [];
  for (const b of blocks) {
    if (!isMap(b) || b.type !== 'paragraph') return false;
    if (got.length) got.push(' ');
    if (styledWords(asList(b.content), undefined, '', 0, got) === null) return false;
  }
  return wordsKey(got) === want;
}
const SPAN_OF = { bold: 'strong', strong: 'strong', italic: 'em', em: 'em', strike: 's', s: 's', strikethrough: 's' };
/** A text run with words, marked only bold, italic and strike, as the bits of its marks not open around it; else -1. */
function styleBits(n, open) {
  if (!isMap(n) || n.type !== 'text' || !only(n, ['type', 'value', 'marks']) || !/\S/.test(str(n.value))) return -1;
  let bits = 0;
  for (const m of asList(n.marks)) {
    const name = typeof m === 'string' ? m : isMap(m) && only(m, ['type']) ? str(m.type) : '';
    if (!Object.hasOwn(SPAN_OF, name)) return -1;
    bits |= BIT[SPAN_OF[name]];
  }
  return bits & ~open;
}
/**
 * Struck runs beside the bold or italic they share, as one span of that mark round them all, so a bold struck
 * a beside a bold b is **~~a~~b**: each written as a leaf of its own, **~~a~~****b** reads back with a literal **
 * between them. Side by side struck runs with the same marks are first one run of their words joined, as
 * ~~a~~~~b~~ can read back as one strike. Only a stretch of two or more runs with a strike in it and more than
 * one set of marks becomes a span; anything else is left as it was. A stretch that fails for a mark fails for
 * every stretch inside it, so each is measured once and the pass stays linear. Nodes and depths in place.
 */
function struckStretches(nodes, depths, open) {
  const n = nodes.length;
  if (n < 2 || stretchMode !== 'on') return nodes;
  const bits = nodes.map((x) => styleBits(x, open));
  // Side by side struck runs with the same marks: one run.
  const merged = [];
  const mergedDepths = [];
  const mergedBits = [];
  for (let i = 0; i < n; ) {
    let j = i + 1;
    if (bits[i] > 0 && bits[i] & BIT.s) while (j < n && bits[j] === bits[i]) j++;
    if (j - i > 1 && depths[i] + 1 < MAX_VALUE_DEPTH) {
      const words = [];
      let d = Infinity;
      for (let k = i; k < j; k++) words.push(str(nodes[k].value)), (d = Math.min(d, depths[k]));
      merged.push({ type: 'text', value: words.join(''), marks: nodes[i].marks }), mergedDepths.push(d), mergedBits.push(bits[i]);
    } else for (let k = i; k < j; k++) merged.push(nodes[k]), mergedDepths.push(depths[k]), mergedBits.push(bits[k]);
    i = j;
  }
  const out = [];
  const outDepths = [];
  const failed = { strong: 0, em: 0 };
  // The end of the stretch from i of runs all marked w, or i when it is not one to wrap.
  const stretch = (i, w) => {
    if (i < failed[w]) return i;
    let j = i;
    let struck = false;
    let mixed = false;
    while (j < merged.length && mergedBits[j] > 0 && mergedBits[j] & BIT[w]) {
      struck ||= (mergedBits[j] & BIT.s) !== 0;
      mixed ||= j > i && mergedBits[j] !== mergedBits[j - 1];
      j++;
    }
    if (j - i >= 2 && struck && mixed) return j;
    failed[w] = j;
    return i;
  };
  for (let i = 0; i < merged.length; ) {
    let w = 'strong';
    let j = mergedBits[i] > 0 ? stretch(i, w) : i;
    if (j === i && mergedBits[i] > 0) j = stretch(i, (w = 'em'));
    let d = Infinity;
    for (let k = i; k < j; k++) d = Math.min(d, mergedDepths[k]);
    if (j > i && d + 4 < MAX_VALUE_DEPTH) {
      out.push({ type: w, children: merged.slice(i, j) }), outDepths.push(d);
      i = j;
    } else out.push(merged[i]), outDepths.push(mergedDepths[i]), i++;
  }
  depths.length = 0;
  for (const d of outDepths) depths.push(d);
  return out;
}
/**
 * Nodes with each such span's children set in its place, at any depth (to MAX_VALUE_DEPTH), so runs joins
 * what then sits side by side: bold a beside an underlined bold b is one **ab**, not **a****b**. Nested marks
 * thus write at most one level per kind of mark, so the strings joined stay linear in the words.
 */
function spread(nodes, open, depth, depths, out = [], bases = undefined) {
  for (let j = 0; j < nodes.length; j++) {
    // Each node at its own depth: bases[j] when a joined span gave its children theirs (runs), else the list's.
    const d = bases?.[j] ?? depth;
    for (const n of unwrap([nodes[j]])) {
      // Two levels a span, its node and its children, as inline counts them, so the cut at MAX_VALUE_DEPTH stays
      // where it was; each node keeps its own depth, so a deep one cuts only its own words.
      if (d + 2 < MAX_VALUE_DEPTH && transparent(n, open)) spread(n.children, open, d + 2, depths, out);
      else out.push(n), depths.push(d);
    }
  }
  return out;
}

/** inline with stretchMode set to `mode` for the call. */
function inlineAs(mode, nodes, depth, linked, open, bases) {
  const was = stretchMode;
  stretchMode = mode;
  try {
    return inline(nodes, depth, linked, open, bases);
  } finally {
    stretchMode = was;
  }
}

/** Inline content as Markua, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false, open = 0, bases = undefined) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return text(str(nodes));
  if (Array.isArray(nodes)) {
    // At the top of a run of styled words with a struck bold or italic in them: written with struck stretches
    // only when that reads back as the same words and marks, else as before.
    if (stretchMode === 'auto' && depth === 0 && open === 0) {
      const found = { struck: false };
      const want = styledWords(nodes, found);
      if (want === null || !found.struck) return inlineAs('off', nodes, depth, linked, open, bases);
      const plain = inlineAs('off', nodes, depth, linked, open, bases);
      const tried = inlineAs('on', nodes, depth, linked, open, bases);
      return tried !== plain && readsBackAs(tried, wordsKey(want)) ? tried : plain;
    }
    const depths = [];
    const at = [];
    const pieces = runs(struckStretches(spread(nodes, open, depth, depths, [], bases), depths, open), depths, at).map((n, i) => inline(n, at[i] + 1, linked, open));
    // Inside an italic or bold, a * run between two words is no closer of it either: see flanked.
    return joined(flanked(pieces, (open & (BIT.em | BIT.strong)) !== 0));
  }
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (bit = 0) => inline(asList(n.children), depth + 1, linked, open | bit, kidsAt.get(n));
  // A mark already open around this span: its words alone, the mark written once by the outer span.
  const mark = (w) => (open & BIT[w] ? kids() : effect(MARKS[w], kids(BIT[w])));
  switch (str(n.type)) {
    case 'text': return leaf(n, linked, open);
    case 'strong': case 'bold': return mark('strong');
    case 'em': case 'italic': return mark('em');
    case 'strike': case 's': case 'strikethrough': return mark('s');
    case 'underline': return kids();
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(n.href, inlineText(asList(n.children)));
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked, open) : esc(objectText(n));
    }
  }
}

/* ── blocks ── */

const LEVELS = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(LEVELS, b.type));
const headingLine = (words, level, book) => (words === '' ? '' : `${book && level === 1 ? '{class: part}\n' : ''}${'#'.repeat(level)} ${words}`);
const heading = (b, c) => headingLine(oneLine(inline(body(b))), levelOf(b), c.book);

// - or 1. an item, a nested list and an item's other blocks under it at its words' column; a checklist's box ☐ or ☒.
function list(b, c, ordered) {
  const start = Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  return join(asList(b.items).map((it, k) => {
    const mark = ordered ? `${start + k}. ` : '- ';
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const pad = (s) => s.split('\n').map((l) => (l === '' ? l : ' '.repeat(mark.length) + l)).join('\n');
    let out = `${mark}${box}${oneLine(inline(itemContent(it)))}`.trimEnd();
    for (const k of listChildren(it)) {
      const s = block(k, c);
      if (s !== '') out += `${LIST_TYPES.includes(k.type) ? '\n' : '\n\n'}${pad(s)}`;
    }
    return out;
  }), '\n');
}

// A callout's letter by its tone word: an aside for a note, a blurb of its class for a warning, tip, error or info; a plain blurb else.
const LETTERS = { note: 'A', warning: 'W', warn: 'W', tip: 'T', success: 'T', danger: 'E', error: 'E', caution: 'E', info: 'I', important: 'I', '': 'I' };
function callout(b, c) {
  const letter = LETTERS[str(b.tone).trim().toLowerCase()] ?? 'B';
  const inner = join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);
  return inner.split('\n').map((l) => (l === '' ? `${letter}>` : `${letter}> ${l}`)).join('\n');
}

// ``` fences longer than any backtick run inside, with the language, a {title} line over them when titled.
function code(source, lang, title = '', caption = '') {
  const src = str(source).replace(/^\n+/, '');
  if (src.trim() === '') return '';
  return join([attrs([nonblank(title) && attr('title', title), nonblank(caption) && attr('caption', caption)].filter(Boolean)), fence(src, lang)], '\n');
}

function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? fence(tex, '').replace(/^(`+)/, '$1$') : `${codeSpan(oneLine(tex))}$`;
}

function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  return join([t, cite && `— ${esc(oneLine(cite))}`], '\n').split('\n').filter(Boolean).map((l) => `> ${l}`).join('\n');
}

// {alt: "…", caption: "…"} over ![alt](src); an unsafe address is its words alone.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  const cap = oneLine(str(caption));
  if (url === null) return join([alt, cap].map((s) => para(esc(s))));
  return join([attrs([alt && attr('alt', alt), cap && attr('caption', cap)].filter(Boolean)), `![${esc(alt)}](${urlEsc(url)})`], '\n');
}

function table(b, c, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `|${Array.from({ length: n }, (_, j) => ` ${oneLine(inline(cellContent(r[j] ?? '')))} |`).join('')}`;
  const rule = `|${' --- |'.repeat(n)}`;
  return join([attrs(nonblank(caption) ? [attr('caption', caption)] : []), row(head), rule, ...cells.map(row)], '\n');
}

function figure(b, c) {
  const k = b.child;
  const cap = str(b.caption);
  if (isMap(k) && k.type === 'image') return image(k, cap);
  if (isMap(k) && k.type === 'table' && tableParts(k)) return table(k, c, cap);
  if (isMap(k) && k.type === 'code') return code(codeSource(k), fieldOf(k, 'lang'), k.filename, cap);
  return join([isMap(k) ? blocks([k], c) : '', nonblank(cap) && effect('*', esc(oneLine(cap)))]);
}

const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
// The doc's notes as [^n]: lines where its footnote block stands, a note no marker names a numbered line; another footnote block's notes are numbered lines.
const noteLines = (list, named) => list.map((t, i) => (t === '' ? '' : named(i + 1) ? `[^${i + 1}]: ${esc(t)}` : `${i + 1}\\. ${esc(t)}`)).filter(Boolean).join('\n\n');
const footnote = (b, c) => (b === c.notesBlock ? '' : noteLines(notesOf(b), () => false));

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in `code`$.
const fallback = (b) => heldText(b, (t) => join(t.split(/\n[ \t]*\n\s*/).map((p) => para(esc(p)))), (tex) => `${codeSpan(tex)}$`);

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b), fieldOf(b, 'lang'), b.filename),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang, t.label) || bold(t.label))),
  diff: (b) => code(str(b.diff), 'diff', [str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · ')),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), para(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '* * *',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return tidy((Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, { ...c, depth: c.depth + 1 }));
  } catch {
    return '';
  }
}

const blocks = (list, c) => join(asList(list).map((b) => block(b, c)));

/**
 * The document as a Markua manuscript: the title as its level 1 heading (unless the first block is a
 * heading saying it, or the doc is a book, whose title Leanpub holds), then the blocks. Each [n] after
 * a word that names one of the doc's notes is its marker [^n], the note a [^n]: line where the doc's
 * footnote block stands.
 */
export function toMarkua(doc) {
  blankSpans = new WeakMap();
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const book = str(meta.kind).trim().toLowerCase() === 'book';
  const named = isMap(doc) && !Array.isArray(doc) && !book ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  notes = notesBlock ? notesOf(notesBlock) : [];
  used = new Set();
  try {
    const c = { depth: 0, notesBlock, book };
    const out = all.map((b) => block(b, c));
    const at = all.indexOf(notesBlock);
    if (at >= 0) out[at] = noteLines(notes, (n) => used.has(n));
    const written = join([named && !said ? headingLine(esc(named), 1, false) : '', ...out]);
    return written === '' ? '' : `${written}\n`;
  } finally {
    notes = [];
    used = new Set();
  }
}
