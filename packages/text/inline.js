// SPDX-License-Identifier: Apache-2.0
// Inline content (text leaves, marks, links, inline nodes) to Markdown or
// plain text. The inline tree is first flattened into leaves that each carry
// their marks; the leaves are then emitted with the fewest delimiters, so
// neighbouring leaves that share a mark share one `**…**` or one link.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { TOO_DEEP, asList, codeSpan, escInline, escLineStart, fullUrl, isMap, isTagName, mdUrl, safeUrl, str } from './util.js';
import { readItem } from './read-aliases.js';
import { wikiOfLink } from './obsidian-flavor.js';
import { escMystText, mystLineStart, mystLink } from './myst-flavor.js';
import { escKramdown, jekyllLineStart } from './jekyll-flavor.js';
import { escGitlabText, gitlabLineStart } from './gitlab-flavor.js';
import { escNotionText, notionLineStart } from './notion-flavor.js';
import { numberText } from './number-text.js';

const unchanged = (text) => text;
const STRONG = { key: 'strong' };
const EM = { key: 'em' };
const STRIKE = { key: 'strike' };
const link = (href) => {
  const url = safeUrl(href);
  return url === null ? null : { key: `link:${url}`, url };
};

/** A text leaf's payload: `value`, else its old name `text`, through the alias table. Any node flattened as text reads so. */
export const leafValue = (n) => textValue(n, unchanged);

// Kanban has already quoted the value of each text slice it made. Pass its
// identity only when reading that field, even if the spread lost or changed type.
function textValue(n, literal) {
  const { name, value } = readItem(n, 'inline:text', 'value');
  return literal(str(value), name === 'value' ? n : undefined);
}

/** An inline node's children as a list: the schema lets them be one string or one node too. */
export const kidsOf = (n) => (typeof n.children === 'string' || isMap(n.children) ? [n.children] : asList(n.children));

/** An inline code node's text: `value`, else its old name `children` read as flat text, through the alias table. */
export function codeValue(n) {
  return codeText(n, unchanged);
}

function codeText(n, literal) {
  const { name, value } = readItem(n, 'inline:code', 'value');
  return name === 'value' ? literal(str(value), n) : flatText(value, 0, literal);
}

/**
 * The flat text of an inline tree, no marks. It counts one level for each list and each node, as
 * validate counts a value's levels, against validate's MAX_VALUE_DEPTH: an inline tree sits below
 * the doc's own levels, so no valid doc reaches it. Past it, the too-deep notice in its place.
 */
export function inlineText(nodes, depth = 0) {
  return flatText(nodes, depth, unchanged);
}

function flatText(nodes, depth, literal) {
  if (depth >= MAX_VALUE_DEPTH) return TOO_DEEP;
  if (typeof nodes === 'string' || typeof nodes === 'number') return literal(str(nodes));
  if (Array.isArray(nodes)) return nodes.map((n) => flatText(n, depth + 1, literal)).join('');
  if (!isMap(nodes)) return '';
  return textValue(nodes, literal) || flatText(nodes.children, depth + 1, literal);
}

/**
 * The pieces of a node of a type no writer knows that hold its words, in order: its title, its
 * text, its content as one run, each of its items, then each of its children. The one path every
 * text writer reads such a node by: a block through the plain-text writer (blocks-prose.js
 * unknown), an inline node through each writer's inline default (unknownRun).
 */
export function unknownPieces(n) {
  const heads = ['title', 'text'].filter((k) => typeof n[k] === 'string' && n[k] !== '').map((k) => n[k]);
  const content = asList(n.content).length ? [n.content] : [];
  return heads.concat(content, asList(n.items), asList(n.children));
}

/** Pieces as one inline run, a space between each, so no two pieces' words join. */
export const spaced = (pieces) => pieces.flatMap((p, i) => (i ? [' ', p] : [p]));

/**
 * The run an unknown inline node is written as: its children as they are when they are all it
 * holds, else every piece of it spaced; null when it holds no list (no children, items or
 * content), so its one display text (objectText) stands.
 */
export function unknownRun(n) {
  const children = asList(n.children);
  if (!children.length && !asList(n.items).length && !('content' in n)) return null;
  const pieces = unknownPieces(n);
  return pieces.length === children.length ? children : spaced(pieces);
}

/** An inline object's display text: the first non-empty text, title, label, name, value. */
export function objectText(n) {
  return displayText(n, unchanged);
}

function displayText(n, literal) {
  for (const k of ['text', 'title', 'label', 'name', 'value']) {
    if (typeof n[k] === 'string' && n[k] !== '') return literal(n[k], k === 'value' ? n : undefined);
  }
  return '';
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k, literal) => {
  if (!isMap(m)) return '';
  const v = (isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k];
  return typeof v === 'string' ? literal(v) : '';
};

const hasLink = (marks) => marks.some((m) => m.url !== undefined);

/** A text leaf's own marks, and the text a replacing mark (tag, blockref, …) puts in its place. */
function leafMarks(node, inherited, literal) {
  let text = textValue(node, literal);
  let code = false;
  const own = [];
  const raw = asList(node.marks);
  // Only the first link mark links, as the HTML renderer makes it the anchor; a refused address links nowhere.
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Read from the last mark, so the first replacing mark's text stands. Each is pushed and the list
  // turned once at the end, back to the marks' order: unshift moved the whole list, a square in their number.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': own.push(STRONG); break;
      case 'italic': case 'em': own.push(EM); break;
      case 'strike': case 's': case 'strikethrough': own.push(STRIKE); break;
      case 'code': code = true; break;
      case 'link': {
        const l = i === firstLink ? link(markAttr(m, 'href', literal)) : null;
        if (l && !hasLink(inherited)) own.push(l);
        break;
      }
      case 'wikilink': text = markAttr(m, 'alias', literal) || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor', literal)}`; break;
      case 'tag': text = `#${markAttr(m, 'name', literal)}`; break;
      case 'valueref': text = markAttr(m, 'fallback', literal); break;
      default: break;
    }
  }
  own.reverse();
  return { text, code, marks: [...inherited, ...own] };
}

/** Replace a block wrapper inside an inline run (a node with a non-empty `content` list) by its content. */
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

/**
 * Inline content as leaves, each with the marks over it. It counts levels as inlineText does, one
 * for each list and each node against validate's MAX_VALUE_DEPTH, so no valid doc reaches the cap.
 * Past it, the words above are kept and the too-deep notice is written once, in place of the rest.
 */
function flatten(nodes, marks, out, depth, literal) {
  if (depth >= MAX_VALUE_DEPTH) return void out.push({ text: TOO_DEEP, marks, code: false });
  if (typeof nodes === 'string' || typeof nodes === 'number') return void out.push({ text: literal(str(nodes)), marks, code: false });
  if (Array.isArray(nodes)) {
    for (const n of unwrap(nodes)) flatten(n, marks, out, depth + 1, literal);
    return;
  }
  if (!isMap(nodes)) return;
  const n = nodes;
  const kids = (extra) => flatten(kidsOf(n), extra ? [...marks, extra] : marks, out, depth + 1, literal);
  const leaf = (text, code = false) => out.push({ text, marks, code });
  switch (str(n.type)) {
    case 'text': return void out.push(leafMarks(n, marks, literal));
    case 'strong': case 'bold': return kids(STRONG);
    case 'em': case 'italic': return kids(EM);
    case 'strike': case 's': case 'strikethrough': return kids(STRIKE);
    case 'underline': return kids(null);
    case 'code': return leaf(codeText(n, literal), true);
    case 'link': return kids(hasLink(marks) ? null : link(literal(str(n.href))));
    case 'wikilink': {
      const words = (literal(str(n.alias)) || flatText(n.children, 0, literal) || literal(str(n.target))).trim();
      return void out.push({ text: words, marks, code: false, wiki: wikiSource(literal(str(n.target)).trim(), words), target: str(n.target).trim(), embed: n.embed === true });
    }
    case 'blockref': return leaf(literal(`^${str(n.anchor)}`));
    case 'tag': return void out.push({ text: `#${literal(str(n.name))}`, marks, code: false, tag: isTagName(str(n.name)) });
    case 'chip': return leaf(literal([str(n.text), str(n.note)].filter(Boolean).join(' — ')));
    case 'valueref': return leaf(literal(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback)));
    default: {
      const run = unknownRun(n);
      return run ? flatten(run, marks, out, depth + 1, literal) : leaf(displayText(n, literal));
    }
  }
}

// A wikilink's Markdown, as import reads it (from-markdown-inline.js WIKILINK): [[target]] when
// its words are its target, else [[target|words]]. A link to _TOC_ keeps its words, as
// [[_TOC_|_TOC_]]: [[_TOC_]] alone is GitLab's contents marker, read as a toc block
// (gitlab-flavor.js loneToc). One import would not read back is null, and its words are written as text.
const WIKI_PART = /^[^[\]\r\n]+$/;
const wikiSource = (target, words) => {
  if (!WIKI_PART.test(target) || target.includes('|') || !WIKI_PART.test(words)) return null;
  return words === target && target !== '_TOC_' ? `[[${target}]]` : `[[${target}|${words}]]`;
};

const OPEN = { strong: '**', em: '*', strike: '~~' };
// A _ run between letters or digits opens and closes no emphasis.
const WORD_START = /^[\p{L}\p{N}]/u;
const WORD_END = /[\p{L}\p{N}]$/u;
// A * or _ closer after punctuation closes only before space or punctuation (not right-flanking
// before a letter or digit): that one is written as a character reference instead.
const PUNCT_END = /[\p{P}\p{S}]$/u;
const charRef = (s) => s.replace(/^./u, (c) => `&#${numberText(c.codePointAt(0))};`);

// A name without the run of / that ends it. Walked back from the end: /\/+$/ retries every / in a
// long run that something else ends, a square in the run's length.
const trimSlashes = (name) => {
  let end = name.length;
  while (end > 0 && name.charCodeAt(end - 1) === 0x2f) end--;
  return name.slice(0, end);
};

// Text import would read otherwise is escaped: a # that would open a tag (from-markdown-inline.js
// isTagName), a %% that would open a comment, and a trailing ^name that would end its block as
// the block's id (from-markdown.js BLOCK_ID).
const escText = (s) =>
  escInline(s)
    .replace(/(^|\s)#([\p{L}\p{N}_-][\p{L}\p{N}_\-/]*)/gu, (m, space, name) => (isTagName(trimSlashes(name)) ? `${space}\\#${name}` : m))
    .replaceAll('%%', '\\%%')
    .replace(/(^|\s)\^([A-Za-z0-9-]+)$/, '$1\\^$2');

/**
 * What emit has written, kept as the pieces it was written in. Each read takes only the end it needs:
 * reading a string built by += (its last character, or from a link's start) copies all of it first,
 * so a paragraph of many links was written in time square in its length. A class, so a run of inline
 * content (every cell of a table is one) makes one object, not a function for each thing it can do.
 */
class Written {
  #parts = [];
  length = 0;

  add(s) {
    if (s === '') return;
    this.#parts.push(s);
    this.length += s.length;
  }

  /** From `at` to the end, taking only the pieces that hold it. */
  from(at) {
    let i = this.#parts.length;
    let start = this.length;
    while (i > 0 && start > at) start -= this.#parts[--i].length;
    const end = this.#parts.slice(i).join('');
    return start < at ? end.slice(at - start) : end;
  }

  /** The last `n` code units. */
  last(n) {
    return this.from(Math.max(0, this.length - n));
  }

  /** Takes everything from `at` off the end, and gives it back. */
  cut(at) {
    const parts = this.#parts;
    const end = this.from(at);
    while (parts.length && this.length - parts.at(-1).length >= at) this.length -= parts.pop().length;
    if (this.length > at) {
      const top = parts.pop();
      parts.push(top.slice(0, top.length - (this.length - at)));
      this.length = at;
    }
    return end;
  }

  /** How many `ch` come right before the last code unit, counted in one walk back across the pieces. */
  runBefore(ch) {
    let n = 0;
    let skip = 1;
    for (let i = this.#parts.length - 1; i >= 0; i--) {
      const piece = this.#parts[i];
      for (let j = piece.length - 1 - skip; j >= 0; j--) {
        if (piece[j] !== ch) return n;
        n++;
      }
      skip = Math.max(0, skip - piece.length);
    }
    return n;
  }

  /** All of it, as one string: the piece itself when there is only one, not a copy of it. */
  text() {
    return this.#parts.length === 1 ? this.#parts[0] : this.#parts.join('');
  }
}

// A "!" with an even run of backslashes before it is bare: before a [ it would open an image, and
// before [[ an Obsidian embed, so it is escaped. Read back from the end only: a regex on all of the
// text per link is quadratic in a long paragraph.
function escapeBang(out) {
  if (out.last(1) !== '!') return;
  if (out.runBefore('\\') % 2 === 0) {
    out.cut(out.length - 1);
    out.add('\\!');
  }
}

// flavor: 'obsidian': text Obsidian would read as maths or a highlight is escaped: every $ ($x$,
// $$x$$), and a = beside another = or at the run's edge, where a run beside it could make ==.
const escObsidian = (s) => s.replace(/\$/g, '\\$').replace(/=/g, (c, i, t) => (i === 0 || i === t.length - 1 || t[i - 1] === '=' || t[i + 1] === '=' ? '\\=' : c));

// flavor: 'obsidian': a footnote marker [n] that names one of the doc's `count` notes is [^n].
const markers = (s, count) => s.replace(/\\\[(\d{1,4})\\\]/g, (m, n) => (Number(n) >= 1 && Number(n) <= count ? `[^${Number(n)}]` : m));

// CommonMark strips one space from each end when both ends of a code span have one.
const inlineCode = (s) => codeSpan(s.startsWith(' ') && s.endsWith(' ') ? ` ${s} ` : s);

// Escape literal parentheses without changing any percent escapes already in the URL.
const linkDestination = (url) => url.split(/([()])/).map((part, i) => (i % 2 ? `\\${part}` : mdUrl(part))).join('');

/** Emit leaves. `md` writes delimiters, a link as [text][n] when `ref` numbers its URL,
 * and a wikilink `wikilink` gives an address (not inside a link) as [words](address);
 * plain text writes a link's URL once, after its text, or its number as "text [n]" when `ref` numbers it.
 * A relative URL is written full against `base` (the baseUrl option), when there is one. */
function emit(leaves, md, ref, bare, base, embeds, wikilink, page, obsidian, myst, jekyll, gitlab, notion, style) {
  const out = new Written();
  let pending = '';
  const stack = [];
  // toMarkdown's style: _ or __ marks, each [opener at, closer at, length] closed since the last
  // leaf. One a word follows is written * or ** instead, as one a word comes before opens so.
  let shut = [];
  // Where the last * or _ closed after punctuation ends, while nothing is written after it.
  let flank = -1;
  const close = (m) => {
    if (m.url === undefined) {
      if (m.mark[0] === '_') shut.push([m.at, out.length, m.mark.length]);
      if (PUNCT_END.test(out.last(2))) flank = out.length + m.mark.length;
      return void out.add(m.mark);
    }
    // A link's close is punctuation after any _ before it, and may rewrite what it holds.
    shut = [];
    // flavor: 'hugo': a link to a relative .json doc is Hugo's ref to its page.
    const shortcode = md && page ? page(m.url) : null;
    if (shortcode) return void out.add(`](${shortcode})`);
    // flavor: 'obsidian': a link to a relative .json doc is a wikilink to its note.
    const wiki = md && obsidian && !ref ? wikiOfLink(out.from(m.start), m.url) : null;
    if (wiki) return void (out.cut(m.start - 1), out.add(wiki));
    // flavor: 'myst': a #link to a heading's target as {ref}, a link to a relative .json doc as {doc}.
    const role = md && myst && !ref ? mystLink(out.from(m.start), m.url, myst.ids) : null;
    if (role) return void (out.cut(m.start - 1), out.add(role));
    const url = fullUrl(m.url, base);
    if (md) return void out.add(ref ? `][${ref(url)}]` : `](${linkDestination(url)})`);
    // `bare` (an excerpt) keeps a link's words and leaves its address out.
    if (bare) return;
    const label = out.from(m.start).trim();
    if (!url.startsWith('#') && label !== url && label !== url.replace(/^(mailto|tel):/i, '')) out.add(ref ? ` [${ref(url)}]` : ` (${url})`);
  };
  for (const leaf of leaves) {
    const marks = md ? leaf.marks : leaf.marks.filter((m) => m.url !== undefined);
    const core = leaf.text.trim();
    if (core === '') {
      pending += leaf.text;
      continue;
    }
    const preserveSpace = md && leaf.code;
    const lead = preserveSpace ? '' : leaf.text.slice(0, leaf.text.length - leaf.text.trimStart().length);
    const trail = preserveSpace ? '' : leaf.text.slice(leaf.text.trimEnd().length);
    let keep = 0;
    while (keep < stack.length && marks.some((m) => m.key === stack[keep].key)) keep++;
    flank = -1;
    while (stack.length > keep) close(stack.pop());
    if (flank !== out.length) flank = -1;
    out.add(pending + lead);
    pending = '';
    for (const m of marks) {
      if (stack.some((s) => s.key === m.key)) continue;
      if (m.url !== undefined) {
        if (md) {
          escapeBang(out);
          out.add('[');
        }
        stack.push({ ...m, start: out.length });
      } else {
        const want = style?.[m.key] ?? OPEN[m.key];
        const mark = want[0] === '_' && WORD_END.test(out.last(2)) ? OPEN[m.key] : want;
        stack.push({ ...m, mark, at: out.length });
        out.add(mark);
      }
    }
    if (shut.length && !leaf.code && WORD_START.test(core) && out.length === shut.at(-1)[1] + shut.at(-1)[2]) {
      // Only the text from the first of these marks on is taken off and rewritten.
      let from = out.length;
      for (const [a] of shut) from = Math.min(from, a);
      let end = out.cut(from);
      for (const [a, b, n] of shut) end = `${end.slice(0, a - from)}${'*'.repeat(n)}${end.slice(a + n - from, b - from)}${'*'.repeat(n)}${end.slice(b + n - from)}`;
      out.add(end);
    }
    shut = [];
    // A note embed is ![[target]] in round-trip Markdown (`embeds`), and its link elsewhere.
    const href = md && wikilink && leaf.target !== undefined && !stack.some((s) => s.url !== undefined) ? wikilink(leaf.target) : null;
    if (typeof href === 'string') {
      escapeBang(out);
      out.add(`[${escInline(core)}]${ref ? `[${ref(href)}]` : `(${mdUrl(href)})`}`);
    } else if (md && leaf.wiki) {
      if (leaf.embed && embeds) out.add(`!${leaf.wiki}`);
      else {
        escapeBang(out);
        out.add(leaf.wiki);
      }
    } else if (preserveSpace) out.add(inlineCode(leaf.text));
    else {
      const words = !md ? core : leaf.tag ? core : obsidian ? markers(escObsidian(escText(core)), obsidian.notes) : myst ? escMystText(escText(core)) : jekyll ? escKramdown(escText(core)) : gitlab ? escGitlabText(escText(core)) : notion ? escNotionText(escText(core)) : escText(core);
      out.add(md && flank === out.length && WORD_START.test(words) ? charRef(words) : words);
    }
    pending = trail;
  }
  while (stack.length) close(stack.pop());
  return out.text() + pending;
}

/**
 * Inline content as Markdown or plain text. In Markdown a line break becomes a
 * hard break and a blank line a new paragraph, each line escaped against
 * starting a block. With `oneLine` (text placed inside a line: headings, table
 * cells, "Label: value") every break becomes a space and only `lineStart`
 * asks for the line-start escape; with `breaks` too, a break stays one "\n",
 * for a table cell to write as <br>. `ref` gives a URL its number: a reference link in Markdown, a note in plain text.
 * With `bare`, plain text writes a link as its text alone; with `base`, a relative link is written full.
 * With `embeds` (round-trip mode), Markdown writes a note embed as ![[target]], else as [[target]].
 * With `wikilink` ((target) => address or null), Markdown writes a wikilink it gives an address as a link.
 * With `page` ((href) => a link destination or null), Markdown writes a link it gives one there as is.
 * With `obsidian` ({ notes }, flavor 'obsidian'), Markdown writes a link to a relative .json doc as a
 * wikilink to its note, and a marker [n] of one of its `notes` footnotes as [^n].
 * With `myst` ({ ids }, flavor 'myst'), Markdown writes a #link to one of the heading `ids` as {ref}, a link to a
 * relative .json doc as {doc}, and escapes what MyST would read as maths, a substitution or a line-start block.
 * With `jekyll` (flavor 'jekyll'), Markdown escapes what kramdown would read as a table, maths, attributes or a definition.
 * With `gitlab` (flavor 'gitlab'), Markdown escapes what GitLab would read as maths, an include or front matter.
 * With `notion` (flavor 'notion'), Markdown escapes what Notion would read as maths or a toggle.
 * With `literal`, quote reserved characters as strings are read, before adjacent fields are joined.
 * With `marks` ({ strong, em }, toMarkdown's style), Markdown writes those markers; a _ one beside a word is * instead.
 */
// Two code runs side by side under the same marks are one code span in Markdown: `a` then `b` would
// write `a``b`, whose `` is no closer, so it reads back as the one span a``b. Their words are joined
// and written once, `ab`, in one walk over the leaves. The same marks are the same set, as emit keeps
// a mark open across leaves that both hold it: in any order, a mark held twice counting once. An
// empty leaf, code or not and under any marks, writes nothing, so it parts no two runs and is left out.
// A mark's key names it whole (a link's holds its URL), as emit compares them, so the set holds the
// keys themselves: building a new string per run cost each run inside a link the length of its URL.
// Runs inside one node share one list of marks, which is the same set with nothing to compare.
const markSet = (marks) => new Set(marks.map((m) => m.key));
const sameMarks = (a, b) => a.size === b.size && [...a].every((k) => b.has(k));
function joinCode(leaves) {
  const out = [];
  let prevSet = null;
  for (const leaf of leaves) {
    if (leaf.text === '') continue;
    const prev = out.at(-1);
    if (leaf.code && prev?.code && (leaf.marks === prev.marks || sameMarks(prevSet, markSet(leaf.marks)))) prev.text += leaf.text;
    else {
      out.push(leaf.code ? { ...leaf } : leaf);
      prevSet = leaf.code ? markSet(leaf.marks) : null;
    }
  }
  return out;
}

export function renderInline(nodes, md, { oneLine = false, lineStart = false, breaks = false, ref = null, bare = false, base = null, embeds = false, wikilink = null, page = null, obsidian = null, myst = null, jekyll = false, gitlab = false, notion = false, marks = null, literal = unchanged } = {}) {
  let leaves = [];
  flatten(nodes, [], leaves, 0, literal);
  if (md) leaves = joinCode(leaves);
  const esc = myst ? mystLineStart : jekyll ? jekyllLineStart : gitlab ? gitlabLineStart : notion ? notionLineStart : escLineStart;
  const s = emit(leaves, md, ref, bare, base, embeds, wikilink, page, obsidian, myst, jekyll, gitlab, notion, marks).replace(/\r\n?/g, '\n');
  if (oneLine) {
    // Each white-space run holding a break becomes one break or space. Matched as whole runs: /\s*\n\s*/
    // retries every start in a long run of spaces with no break, a square in the run's length.
    const flat = s.trim().replace(/\s+/g, (run) => (run.includes('\n') ? (breaks ? '\n' : ' ') : run));
    return md && lineStart ? esc(flat) : flat;
  }
  if (!md) return s.trim();
  return s
    .trim()
    .split(/\n[ \t]*\n\s*/)
    .map((p) => p.split('\n').map((l) => esc(l).trimEnd()).join('\\\n'))
    .join('\n\n');
}
