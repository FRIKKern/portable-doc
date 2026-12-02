// SPDX-License-Identifier: Apache-2.0
// Inline content (text leaves, marks, links, inline nodes) to Markdown or
// plain text. The inline tree is first flattened into leaves that each carry
// their marks; the leaves are then emitted with the fewest delimiters, so
// neighbouring leaves that share a mark share one `**…**` or one link.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { TOO_DEEP, asList, codeSpan, escInline, escLineStart, fullUrl, isMap, isTagName, mdUrl, safeUrl, str } from './util.js';
import { itemOf, readItem } from './read-aliases.js';
import { docName } from './obsidian-flavor.js';

const STRONG = { key: 'strong' };
const EM = { key: 'em' };
const STRIKE = { key: 'strike' };
// With `obs` (flavor 'obsidian') a relative link to a doc, Note.json, keeps the note it names as `doc`.
const link = (href, obs = false) => {
  const doc = obs ? docName(href) : null;
  const url = safeUrl(href) ?? (doc === null ? null : str(href).trim());
  return url === null ? null : { key: `link:${url}`, url, ...(doc === null ? {} : { doc }) };
};

/** A text leaf's payload: `value`, else its old name `text`, through the alias table. Any node flattened as text reads so. */
export const leafValue = (n) => str(itemOf(n, 'inline:text', 'value'));

/** An inline code node's text: `value`, else its old name `children` read as flat text, through the alias table. */
export function codeValue(n) {
  const { name, value } = readItem(n, 'inline:code', 'value');
  return name === 'value' ? str(value) : inlineText(value);
}

/**
 * The flat text of an inline tree, no marks. It counts one level for each list and each node, as
 * validate counts a value's levels, against validate's MAX_VALUE_DEPTH: an inline tree sits below
 * the doc's own levels, so no valid doc reaches it. Past it, the too-deep notice in its place.
 */
export function inlineText(nodes, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return TOO_DEEP;
  if (typeof nodes === 'string' || typeof nodes === 'number') return str(nodes);
  if (Array.isArray(nodes)) return nodes.map((n) => inlineText(n, depth + 1)).join('');
  if (!isMap(nodes)) return '';
  return leafValue(nodes) || inlineText(nodes.children, depth + 1);
}

/** An inline object's display text: the first non-empty text, title, label, name, value. */
export function objectText(n) {
  for (const k of ['text', 'title', 'label', 'name', 'value']) if (typeof n[k] === 'string' && n[k] !== '') return n[k];
  return '';
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => {
  if (!isMap(m)) return '';
  const v = (isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k];
  return typeof v === 'string' ? v : '';
};

const hasLink = (marks) => marks.some((m) => m.url !== undefined);

/** A text leaf's own marks, and the text a replacing mark (tag, blockref, …) puts in its place. */
function leafMarks(node, inherited, obs) {
  let text = leafValue(node);
  let code = false;
  const own = [];
  const raw = asList(node.marks);
  // Only the first link mark links, as the HTML renderer makes it the anchor; a refused address links nowhere.
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': own.unshift(STRONG); break;
      case 'italic': case 'em': own.unshift(EM); break;
      case 'strike': case 's': case 'strikethrough': own.unshift(STRIKE); break;
      case 'code': code = true; break;
      case 'link': {
        const l = i === firstLink ? link(markAttr(m, 'href'), obs) : null;
        if (l && !hasLink(inherited)) own.unshift(l);
        break;
      }
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  return { text, code, marks: [...inherited, ...own] };
}

/** Replace a block wrapper inside an inline run (a node with a non-empty `content` list) by its content. */
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

/**
 * Inline content as leaves, each with the marks over it. It counts levels as inlineText does, one
 * for each list and each node against validate's MAX_VALUE_DEPTH, so no valid doc reaches the cap.
 * Past it, the words above are kept and the too-deep notice is written once, in place of the rest.
 */
function flatten(nodes, marks, out, depth, obs = false) {
  if (depth >= MAX_VALUE_DEPTH) return void out.push({ text: TOO_DEEP, marks, code: false });
  if (typeof nodes === 'string' || typeof nodes === 'number') return void out.push({ text: str(nodes), marks, code: false });
  if (Array.isArray(nodes)) {
    for (const n of unwrap(nodes)) flatten(n, marks, out, depth + 1, obs);
    return;
  }
  if (!isMap(nodes)) return;
  const n = nodes;
  const kids = (extra) => flatten(asList(n.children), extra ? [...marks, extra] : marks, out, depth + 1, obs);
  const leaf = (text, code = false) => out.push({ text, marks, code });
  switch (str(n.type)) {
    case 'text': return void out.push(leafMarks(n, marks, obs));
    case 'strong': case 'bold': return kids(STRONG);
    case 'em': case 'italic': return kids(EM);
    case 'strike': case 's': case 'strikethrough': return kids(STRIKE);
    case 'underline': return kids(null);
    case 'code': return leaf(codeValue(n), true);
    case 'link': return kids(hasLink(marks) ? null : link(str(n.href), obs));
    case 'wikilink': {
      const words = (str(n.alias) || inlineText(n.children) || str(n.target)).trim();
      return void out.push({ text: words, marks, code: false, wiki: wikiSource(str(n.target).trim(), words), target: str(n.target).trim(), embed: n.embed === true });
    }
    case 'blockref': return leaf(`^${str(n.anchor)}`);
    case 'tag': return void out.push({ text: `#${str(n.name)}`, marks, code: false, tag: isTagName(str(n.name)) });
    case 'chip': return leaf([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return leaf(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default:
      if (asList(n.children).length || 'content' in n) return kids(null);
      return leaf(objectText(n));
  }
}

// A wikilink's Markdown, as import reads it (from-markdown-inline.js WIKILINK): [[target]] when
// its words are its target, else [[target|words]]. One import would not read back is null, and
// its words are written as text.
const WIKI_PART = /^[^[\]\r\n]+$/;
const wikiSource = (target, words) => {
  if (!WIKI_PART.test(target) || target.includes('|') || !WIKI_PART.test(words)) return null;
  return words === target ? `[[${target}]]` : `[[${target}|${words}]]`;
};

/**
 * Flavor 'obsidian': the leaves under one link to a doc (link's `doc`) as one wikilink leaf,
 * [[Note#heading|words]], with the marks over all of them. A run holding code, a tag or a
 * wikilink, or words a wikilink cannot hold, stays a link.
 */
function docWikis(leaves) {
  const out = [];
  for (let i = 0; i < leaves.length; ) {
    const m = leaves[i].marks.find((k) => k.doc !== undefined);
    let j = i + 1;
    while (m && j < leaves.length && leaves[j].marks.some((k) => k.key === m.key)) j++;
    const run = leaves.slice(i, j);
    const text = run.map((l) => l.text).join('');
    const wiki = m && !run.some((l) => l.code || l.tag || l.wiki !== undefined) ? wikiSource(m.doc, text.trim() || m.doc) : null;
    if (wiki) out.push({ text: text.trim() === '' ? m.doc : text, code: false, wiki, marks: leaves[i].marks.filter((k) => k !== m && run.every((l) => l.marks.some((x) => x.key === k.key))) });
    else for (const l of run) out.push(l);
    i = j;
  }
  return out;
}

const OPEN = { strong: '**', em: '*', strike: '~~' };

// Text import would read otherwise is escaped: a # that would open a tag (from-markdown-inline.js
// isTagName), a %% that would open a comment, and a trailing ^name that would end its block as
// the block's id (from-markdown.js BLOCK_ID).
const escText = (s) =>
  escInline(s)
    .replace(/(^|\s)#([\p{L}\p{N}_-][\p{L}\p{N}_\-/]*)/gu, (m, space, name) => (isTagName(name.replace(/\/+$/, '')) ? `${space}\\#${name}` : m))
    .replaceAll('%%', '\\%%')
    .replace(/(^|\s)\^([A-Za-z0-9-]+)$/, '$1\\^$2');

// A "!" with an even run of backslashes before it is bare: before a [ it would open an image, and
// before [[ an Obsidian embed, so it is escaped. Read back from the end only: a regex on all of the
// text per link is quadratic in a long paragraph.
function escapeBang(out) {
  if (!out.endsWith('!')) return out;
  let k = out.length - 1;
  while (k > 0 && out[k - 1] === '\\') k--;
  return (out.length - 1 - k) % 2 === 0 ? out.slice(0, -1) + '\\!' : out;
}

/** Emit leaves. `md` writes delimiters, a link as [text][n] when `ref` numbers its URL,
 * and a wikilink `wikilink` gives an address (not inside a link) as [words](address);
 * plain text writes a link's URL once, after its text, or its number as "text [n]" when `ref` numbers it.
 * A relative URL is written full against `base` (the baseUrl option), when there is one. */
function emit(leaves, md, ref, bare, base, embeds, wikilink) {
  let out = '';
  let pending = '';
  const stack = [];
  const close = (m) => {
    if (m.url === undefined) return void (out += OPEN[m.key]);
    const url = fullUrl(m.url, base);
    if (md) return void (out += ref ? `][${ref(url)}]` : `](${mdUrl(url)})`);
    // `bare` (an excerpt) keeps a link's words and leaves its address out.
    if (bare) return;
    const label = out.slice(m.start).trim();
    if (!url.startsWith('#') && label !== url && label !== url.replace(/^(mailto|tel):/i, '')) out += ref ? ` [${ref(url)}]` : ` (${url})`;
  };
  for (const leaf of leaves) {
    const marks = md ? leaf.marks : leaf.marks.filter((m) => m.url !== undefined);
    const core = leaf.text.trim();
    const lead = leaf.text.slice(0, leaf.text.length - leaf.text.trimStart().length);
    const trail = leaf.text.slice(leaf.text.trimEnd().length);
    if (core === '') {
      pending += leaf.text;
      continue;
    }
    let keep = 0;
    while (keep < stack.length && marks.some((m) => m.key === stack[keep].key)) keep++;
    while (stack.length > keep) close(stack.pop());
    out += pending + lead;
    pending = '';
    for (const m of marks) {
      if (stack.some((s) => s.key === m.key)) continue;
      if (m.url !== undefined) {
        if (md) out = escapeBang(out) + '[';
        stack.push({ ...m, start: out.length });
      } else {
        out += OPEN[m.key];
        stack.push(m);
      }
    }
    // A note embed is ![[target]] in round-trip Markdown (`embeds`), and its link elsewhere.
    const href = md && wikilink && leaf.target !== undefined && !stack.some((s) => s.url !== undefined) ? wikilink(leaf.target) : null;
    if (typeof href === 'string') out = `${escapeBang(out)}[${escInline(core)}]${ref ? `[${ref(href)}]` : `(${mdUrl(href)})`}`;
    else if (md && leaf.wiki) out = leaf.embed && embeds ? `${out}!${leaf.wiki}` : escapeBang(out) + leaf.wiki;
    else out += !md ? core : leaf.code ? codeSpan(core) : leaf.tag ? core : escText(core);
    pending = trail;
  }
  while (stack.length) close(stack.pop());
  return out + pending;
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
 * With `obsidian` (flavor 'obsidian'), Markdown writes a relative link to a doc as a wikilink (docWikis).
 */
export function renderInline(nodes, md, { oneLine = false, lineStart = false, breaks = false, ref = null, bare = false, base = null, embeds = false, wikilink = null, obsidian = false } = {}) {
  const leaves = [];
  const obs = md && obsidian;
  flatten(nodes, [], leaves, 0, obs);
  const s = emit(obs ? docWikis(leaves) : leaves, md, ref, bare, base, embeds, wikilink).replace(/\r\n?/g, '\n');
  if (oneLine) {
    const flat = s.trim().replace(/\s*\n\s*/g, breaks ? '\n' : ' ');
    return md && lineStart ? escLineStart(flat) : flat;
  }
  if (!md) return s.trim();
  return s
    .trim()
    .split(/\n[ \t]*\n\s*/)
    .map((p) => p.split('\n').map((l) => escLineStart(l).trimEnd()).join('\\\n'))
    .join('\n\n');
}
