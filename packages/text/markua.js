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
/**
 * [written](address) for a safe address, the words already written as Markua, marks and all, any space
 * around them left outside the brackets; no words write the address. An unsafe address: the words alone.
 */
function linkOf(href, written) {
  const url = safeUrl(str(href).trim());
  if (url === null) return written;
  if (written.trim() === '') return `[${esc(url)}](${urlEsc(url)})`;
  return effect('[', written, `](${urlEsc(url)})`);
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: '**', em: '*', s: '~~', sup: '^', sub: '~' };
// Code on one line; code of only spaces a space, so the words around it stay apart.
const mono = (v) => (oneLine(str(v)) === '' ? (str(v) === '' ? '' : ' ') : codeSpan(oneLine(str(v))));

function leaf(n, linked) {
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
  // Each branch writes only what it keeps: text() counts a [n] it writes as a used note. Inside a link a
  // run's words are one line, as the link's own words are, and a [n] is its words. A link to an unsafe
  // address writes no link, so its words are written as any run's, their spaces kept.
  const linking = href !== undefined && safeUrl(str(href).trim()) !== null;
  let out;
  if (code) out = mono(words);
  else if (linking) out = esc(oneLine(str(words)));
  else out = linked ? esc(str(words).replace(/\s+/g, ' ')) : text(words);
  if (linking) out = linkOf(href, out);
  for (const w of wraps) out = effect(MARKS[w], out);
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
/** A text run with nothing on it but its words and marks, among them `kind` (strong or em). */
const leafWith = (n, kind) => isMap(n) && n.type === 'text' && only(n, ['type', 'value', 'marks']) && asList(n.marks).some((m) => EMPHASIS[markName(m)] === kind);
/** The emphasis, strong or em, that two nodes side by side both carry, as a span or as a run's mark; else ''. */
function sharedEmphasis(a, b) {
  for (const kind of ['strong', 'em']) {
    if ((spanKind(a) === kind || leafWith(a, kind)) && (spanKind(b) === kind || leafWith(b, kind))) return kind;
  }
  return '';
}
/** A run with its `kind` marks taken off, to sit inside a span of that kind. */
const without = (n, kind) => {
  const marks = asList(n.marks).filter((m) => EMPHASIS[markName(m)] !== kind);
  return marks.length ? { type: 'text', value: leafValue(n), marks } : { type: 'text', value: leafValue(n) };
};
/**
 * Adjacent unmarked text runs (and bare strings) as one text node, so esc reads across their edge: an & ending one and amp; opening the next is &amp;.
 * Adjacent bold (or italic) spans, text runs with the same bold/italic marks, and code, as one: written apart, *a**b* reads back as one span
 * holding a literal **, and `a``b` as code holding ``. Only nodes with nothing else on them join; what writes nothing between them is
 * dropped first, and their words join before any is written (parts joined once, so the join stays linear).
 */
function runs(nodes) {
  const out = [];
  let words = null;
  let kind = '';
  let parts = null;
  const flushWords = () => {
    if (words) out.push({ type: 'text', value: words.join('') });
    words = null;
  };
  const flushParts = () => {
    if (parts) out[out.length - 1].value = parts.join('');
    parts = null;
  };
  for (const n of nodes) {
    if (blank(n)) continue;
    if (typeof n === 'string' || (isMap(n) && n.type === 'text' && asList(n.marks).length === 0)) {
      flushParts();
      (words ??= []).push(typeof n === 'string' ? n : leafValue(n));
      kind = '';
      continue;
    }
    flushWords();
    const span = spanKind(n);
    const marked = span ? '' : codeNode(n) ? 'code' : leafKind(n);
    // Code of only spaces is written as a space, not as code, so it joins nothing.
    const now = span ? `span:${span}` : marked === 'code' ? (/\S/.test(codeNode(n) ? n.value : leafValue(n)) ? 'code' : '') : marked ? `leaf:${marked}` : '';
    if (now && now === kind) {
      if (span) for (const c of n.children) out[out.length - 1].children.push(c);
      else parts.push(codeNode(n) ? n.value : leafValue(n));
      continue;
    }
    // Two side by side that are both italic (or both bold), a span or a run with that mark among others
    // (a link, strike, code), join under one span holding each without it: written apart, *a* then *b*
    // is *a**b*, which reads back as a literal **. Each node is moved once, so the join stays linear.
    flushParts();
    const last = out[out.length - 1];
    const shared = sharedEmphasis(last, n);
    if (shared) {
      const into = spanKind(last) === shared ? last : (out[out.length - 1] = { type: shared, children: [without(last, shared)] });
      if (spanKind(n) === shared) for (const c of n.children) into.children.push(c);
      else into.children.push(without(n, shared));
      kind = `span:${shared}`;
      continue;
    }
    flushParts();
    if (span) out.push({ type: n.type, children: [...n.children] });
    else if (now) {
      out.push(marked === 'code' ? { type: 'code', value: '' } : { type: 'text', value: '', marks: n.marks });
      parts = [codeNode(n) ? n.value : leafValue(n)];
    } else out.push(n);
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
 */
function flanked(pieces) {
  let prev = -1;
  for (let i = 0; i < pieces.length; i++) {
    if (pieces[i] === '') continue;
    if (prev >= 0) {
      const a = pieces[prev];
      const b = pieces[i];
      // A closer ending a: the character before its run.
      const end = a[a.length - 1];
      const first = pointAt(b, 0);
      // An _ (written only for an italic parted from a * run, parted) ends no italic before a word at all.
      if (end === '_' && isWord(first) && refable(first) && endsInMark(a, '_')) pieces[i] = ref(first) + b.slice(first.length);
      else if (FLANKED.has(end) && isWord(first) && refable(first)) {
        let k = a.length - 1;
        while (k > 0 && a[k - 1] === end) k--;
        // An odd run of \ before the run escapes its first character, a literal * or ~ (punctuation), and
        // what is left of the run is the closer; with nothing left, a ends in text and ends no mark.
        let slashes = k;
        while (slashes > 0 && a[slashes - 1] === '\\') slashes--;
        if ((k - slashes) % 2 === 1) k++;
        if (k > 0 && k < a.length && !isWord(pointBefore(a, k))) pieces[i] = ref(first) + b.slice(first.length);
      }
      // An opener starting b (text writes every * and ~ escaped, so one leading b is a mark): the character after its run.
      const now = pieces[i];
      const start = now[0];
      const last = pointBefore(a, a.length);
      // An _ opens no italic after a word at all.
      if (start === '_' && isWord(last) && refable(last)) pieces[prev] = a.slice(0, -last.length) + ref(last);
      else if (FLANKED.has(start) && isWord(last) && refable(last)) {
        let k = 1;
        while (k < now.length && now[k] === start) k++;
        if (k < now.length && !isWord(pointAt(now, k))) pieces[prev] = a.slice(0, -last.length) + ref(last);
      }
    }
    prev = i;
  }
  return pieces;
}

/** Whether s ends in a `c` that is markup: not one escaped by an odd run of \ before it. */
function endsInMark(s, c) {
  if (s[s.length - 1] !== c) return false;
  let k = s.length - 1;
  while (k > 0 && s[k - 1] === '\\') k--;
  return (s.length - 1 - k) % 2 === 0;
}
/** Whether written words, spaces aside, open with a `c` or end in one that is markup. */
function edged(s, c) {
  const core = s.trim();
  return core[0] === c || endsInMark(core, c);
}
const starEdged = (s) => edged(s, '*');
// An italic's _ beside an _ of the words inside it would run into it as __, so such an italic keeps its *.
const underEdged = (s) => edged(s, '_');
/**
 * Whether a node is written as one italic outside all else: an italic span (effect('*', …)), or a run whose
 * outermost mark is italic. leaf() wraps its marks from the last to the first, so the first bold, italic,
 * strike, sup or sub mark it carries is the outermost.
 */
function italicOutside(n, depth = 0) {
  if (!isMap(n) || depth >= MAX_VALUE_DEPTH) return false;
  if (n.type === 'em' || n.type === 'italic') return true;
  // An underline writes its words alone, so one round a single italic is that italic.
  if (n.type === 'underline') return asList(n.children).length === 1 && italicOutside(asList(n.children)[0], depth + 1);
  if (n.type !== 'text') return false;
  for (const m of asList(n.marks)) {
    const name = markName(m);
    if (name === 'italic' || name === 'em') return true;
    if (['bold', 'strong', 'strike', 's', 'strikethrough', 'sup', 'superscript', 'sub', 'subscript'].includes(name)) return false;
  }
  return false;
}
/** A piece written as one italic (spaces outside) with its first and last * as _; null if it is no such piece. */
function underscored(s, node) {
  if (!italicOutside(node)) return null;
  const lead = s.length - s.trimStart().length;
  const end = s.trimEnd().length;
  if (end - lead < 3 || s[lead] !== '*' || s[end - 1] !== '*') return null;
  return `${s.slice(0, lead)}_${s.slice(lead + 1, end - 1)}_${s.slice(end)}`;
}
/**
 * Written inline pieces (each the node of `nodes` at its index; `starred` when they are a bold's words)
 * with each seam where one piece's closing * run meets the next one's opening * run parted: run together,
 * the reader pairs the stars across the seam, so *a**b*** then **c** is *a**b*****c**, and *a* then
 * **b*c*d** is *a***b*c*d**, neither read as written. A piece whose node is written as one italic
 * (italicOutside), on either side and the next first, is written _…_ instead, which pairs only with _;
 * never one beside another _, which would run into it as __. A bold's own ** meet its first and last
 * pieces the same way. A piece is rewritten at most once, so it stays linear; flanked then makes sure
 * each _ opens and ends its italic there.
 */
function parted(pieces, nodes, starred = false) {
  // Each piece's next one with words: an _ written beside another _ would run into it as __.
  const next = new Array(pieces.length).fill(-1);
  for (let i = pieces.length - 1, seen = -1; i >= 0; i--) {
    next[i] = seen;
    if (pieces[i] !== '') seen = i;
  }
  const under = (i, left) => {
    if ((left >= 0 && endsInMark(pieces[left], '_')) || (next[i] >= 0 && pieces[next[i]][0] === '_')) return false;
    const u = underscored(pieces[i], nodes[i]);
    if (u === null) return false;
    pieces[i] = u;
    return true;
  };
  if (starred) {
    // The words of a bold: its own ** stand before the first piece with words and after the last.
    let first = 0;
    while (first < pieces.length && pieces[first].trim() === '') first++;
    let last = pieces.length - 1;
    while (last > first && pieces[last].trim() === '') last--;
    if (first < pieces.length) {
      if (pieces[first].trimStart()[0] === '*') under(first, -1);
      let left = last - 1;
      while (left >= 0 && pieces[left] === '') left--;
      if (endsInMark(pieces[last].trimEnd(), '*')) under(last, last === first ? -1 : left);
    }
  }
  // The piece with words before prev, and prev, the one before i.
  let prior = -1;
  let prev = -1;
  for (let i = 0; i < pieces.length; i++) {
    if (pieces[i] === '') continue;
    const a = prev >= 0 ? pieces[prev] : '';
    if (pieces[i][0] === '*' && endsInMark(a, '*') && !under(i, prev)) under(prev, prior);
    prior = prev;
    prev = i;
  }
  return pieces;
}

/**
 * The nodes with each underline (which Markua writes as its words alone) replaced by its words, to `room`
 * levels, so what sits beside an underline's edge is written as beside it: an italic ending one underline
 * and one opening the next join, never run into each other as __. Each node is looked at once.
 */
function seeThrough(nodes, room, out = []) {
  for (const n of unwrap(nodes)) {
    if (isMap(n) && n.type === 'underline' && room > 1) seeThrough(asList(n.children), room - 1, out);
    else out.push(n);
  }
  return out;
}
// Spans whose words dropKind looks into: bold, italic, strike and links. Each is copied, never changed.
const HOLDERS = new Set(['strong', 'bold', 'em', 'italic', 'strike', 's', 'strikethrough', 'link']);
/**
 * The words of a bold (or italic) span with the bold (or italic) inside them taken off, at any depth to
 * `room` levels: a span of the same kind is its words, a run's same mark is dropped, and another span is
 * copied with its words so. Markua reads bold in bold as one bold, and written nested their stars run
 * together (****), or a bold inside an italic inside a bold ends the outer one. Once a bold's words are
 * looked through no bold is left in them, so each node is looked at once for bold and once for italic.
 */
function dropKind(nodes, kind, room, out = []) {
  for (const n of unwrap(nodes)) {
    if (room > 1 && (spanKind(n) === kind || (isMap(n) && n.type === 'underline'))) dropKind(asList(n.children), kind, room - 1, out);
    else if (leafWith(n, kind)) out.push(without(n, kind));
    else if (room > 1 && isMap(n) && HOLDERS.has(n.type) && Array.isArray(n.children)) out.push({ ...n, children: dropKind(n.children, kind, room - 1) });
    else out.push(n);
  }
  return out;
}
/**
 * Inline content as Markua, counting levels to MAX_VALUE_DEPTH as the plain-text writer does, but for an
 * underline: its words stand in its place (seeThrough), so it adds no level of its own.
 */
function inline(nodes, depth = 0, linked = false, starred = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return text(str(nodes));
  if (Array.isArray(nodes)) {
    const list = runs(seeThrough(nodes, MAX_VALUE_DEPTH - depth));
    return joined(flanked(parted(list.map((n) => inline(n, depth + 1, linked)), list, starred)));
  }
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  switch (str(n.type)) {
    case 'text': return leaf(n, linked);
    // A bold's stars and those of an italic at the edge of its words would run together: bold holding
    // italic b, x, italic c is ***b*x*c***, which reads the stars wrong. That italic is written _…_ (parted).
    case 'strong': case 'bold': return effect('**', inline(dropKind(asList(n.children), 'strong', MAX_VALUE_DEPTH - depth), depth + 1, linked, true));
    // An italic whose words open or end in a * mark (a bold at their edge) is written _…_, so its own *
    // never runs into the bold's: italic round bold a, b, bold c is _**a**b**c**_, not ***a**b**c***;
    // unless those words open or end in an _ of their own.
    case 'em': case 'italic': { const k = inline(dropKind(asList(n.children), 'em', MAX_VALUE_DEPTH - depth), depth + 1, linked); return effect(starEdged(k) && !underEdged(k) ? '_' : '*', k); }
    case 'strike': case 's': case 'strikethrough': return effect('~~', kids());
    case 'underline': return kids();
    case 'code': return mono(codeValue(n));
    // A link's words keep their marks and code; a link inside it is its words.
    case 'link': return linked ? kids() : linkOf(n.href, inline(asList(n.children), depth + 1, true));
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      const run = unknownRun(n);
      return run ? inline(run, depth + 1, linked) : esc(objectText(n));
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
