// SPDX-License-Identifier: Apache-2.0
// render --format xwiki: a doc as XWiki 2.1 syntax, for a page in an XWiki space. = to ====== headings with
// matching closers, ** // __ -- ## ^^ ,, marks, [[words>>url]], [[words>>slug]] for another doc and
// [[words>>||anchor="id"]] for a heading, [[image:src||alt="alt"]] images, * and 1. lists nested by repeat
// (** 11. *1. 1*.), ; term and : definition lines, |= head and | body cells, {{code}}, > quotes,
// {{info}} {{warning}} {{error}} {{success}} callouts, {{id/}}, {{toc/}} and ----. Doc text goes through
// one escape, esc: a ~ before each character XWiki could read as markup, so {{ }} in doc text never opens a
// macro. Code is written as written inside {{code}}, which XWiki never reads as markup. This file is the whole of it.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { anchor, slug } from '../heading-anchors.js';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel, calloutTone } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

const norm = (s) => str(s).replace(/\r\n?/g, '\n');
// Each ~ [ ] { } | \ < >, each character of a doubled ** // __ -- ## ^^ ,, run, ((( / ))), and the ( or ) of a (% %).
const MARKUP = /[~[\]{}|\\<>]|([*/_#^,-])\1+|\({3,}|\){3,}|\((?=%)|%(?=\))/g;
const MARKUP_HEADING = /[~[\]{}|\\<>=]|([*/_#^,-])\1+|\({3,}|\){3,}|\((?=%)|%(?=\))/g;
const MARKUP_AT = new RegExp(MARKUP.source, 'y');
const MARKUP_HEADING_AT = new RegExp(MARKUP_HEADING.source, 'y');
// A web address in text stays as written, so XWiki links it; it ends where XWiki's would.
const URL_RUN = /(?<![\p{L}\p{N}_])https?:\/\/[^\s<>"'[\]{}|]+/gu;
const URL_HAZARD = /\\|\({3,}|\){3,}|\(%|%\)|([*/_#^,-])\1+/;
const tilde = (run) => run.replace(/[^]/g, '~$&');
/** Text as XWiki shows it as written: the one escape every word of the doc outside code goes through. */
const esc = (s, inHeading = false, trailHazard = false) => {
  const t = norm(s);
  const re = inHeading ? MARKUP_HEADING : MARKUP;
  const reAt = inHeading ? MARKUP_HEADING_AT : MARKUP_AT;
  let out = '';
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    const end = m.index + m[0].length;
    const body = m[0].slice(m[0].indexOf('://') + 3);
    reAt.lastIndex = end;
    const nextEscaped = end < t.length ? reAt.test(t) : trailHazard;
    const run = URL_HAZARD.test(body) || (inHeading && body.includes('=')) || nextEscaped
      ? `~${m[0][0]}${m[0].slice(1).replace(re, tilde)}`
      : m[0];
    out += t.slice(at, m.index).replace(re, tilde) + run;
    at = end;
  }
  return out + t.slice(at).replace(re, tilde);
};
// A line that would open a heading, a list item or a definition shows its first character as written.
const atStart = (l) => l.replace(/^(?:[=*;:]|(?=[*1]*(?:\*\.?|\.)(?:[ \t]|$))1)/, '~$&');
const oneLine = (s) => norm(s).replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// A parameter's value between quotes in [[...||k="v"]]: ~, \, ", ], { and } escaped with ~ as XWiki 2.1 reads them,
// so no parameter value (such as image alt or anchor) can close an enclosing macro like {{/warning}} or interact with \-escapes.
const param = (s) => `"${oneLine(s).replace(/[~\\"\]{}]/g, '~$&')}"`;
// A macro parameter's value between quotes in {{macro k="v"/}}: ~, \, ", { and } escaped with ~.
const macroParam = (s) => `"${oneLine(s).replace(/[~\\"{}]/g, '~$&')}"`;

/* ── inline segments: raw text stays apart from emitted markup until line rendering ── */

const rawSeg = (s) => {
  const t = str(s);
  return t === '' ? [] : [{ raw: true, text: t }];
};
const emitSeg = (text) => (text === '' ? [] : [{ raw: false, text }]);
const PARA_SEP = /\n[ \t]*\n\s*/;
const MARK_CHARS = new Set(['*', '/', '_', '#', '^', ',', '-']);

function coalesce(segs, normalize = true) {
  const out = [];
  for (const seg of segs) {
    if (seg.text === '') continue;
    if (seg.raw && out.at(-1)?.raw) out[out.length - 1] = { raw: true, text: out[out.length - 1].text + seg.text };
    else out.push(seg.raw ? { raw: true, text: seg.text } : seg);
  }
  if (normalize) for (const seg of out) if (seg.raw) seg.text = norm(seg.text);
  return out;
}

function splitParas(segs) {
  const paras = [[]];
  for (const seg of coalesce(segs)) {
    if (seg.br) {
      paras.push([]);
      continue;
    }
    if (!seg.raw) {
      paras[paras.length - 1].push(seg);
      continue;
    }
    const parts = seg.text.split(PARA_SEP);
    parts.forEach((part, i) => {
      if (i > 0) paras.push([]);
      if (part !== '') paras[paras.length - 1].push({ raw: true, text: part });
    });
  }
  return paras;
}

function splitLines(segs) {
  const lines = [[]];
  for (const seg of coalesce(segs)) {
    if (!seg.raw) {
      lines[lines.length - 1].push(seg);
      continue;
    }
    const parts = seg.text.split('\n');
    parts.forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part !== '') lines[lines.length - 1].push({ raw: true, text: part });
    });
  }
  return lines;
}

function trimSegs(segs) {
  const mid = segs.map((s) => ({ ...s }));
  let lead = '';
  let trail = '';
  while (mid.length && mid[0].raw && /^\s+$/.test(mid[0].text)) lead += mid.shift().text;
  if (mid.length && mid[0].raw) {
    const m = /^\s+/.exec(mid[0].text);
    if (m) {
      lead += m[0];
      mid[0].text = mid[0].text.slice(m[0].length);
    }
  }
  while (mid.length && mid.at(-1).raw && /^\s+$/.test(mid.at(-1).text)) trail = mid.pop().text + trail;
  if (mid.length && mid.at(-1).raw) {
    const m = /\s+$/.exec(mid.at(-1).text);
    if (m) {
      trail = m[0] + trail;
      mid[mid.length - 1].text = mid.at(-1).text.slice(0, -m[0].length);
    }
  }
  return { lead, mid, trail };
}

// A mark around inline segments, spaces outside, repeated per paragraph so marks survive \n\n.
function markSegs([m], segs) {
  const paras = splitParas(segs);
  const out = [];
  paras.forEach((p, i) => {
    if (i > 0) out.push({ raw: false, text: '\n\n', br: true });
    const { lead, mid, trail } = trimSegs(p);
    if (!mid.length) {
      if (lead) out.push({ raw: true, text: lead });
      if (trail) out.push({ raw: true, text: trail });
      return;
    }
    if (lead) out.push({ raw: true, text: lead });
    out.push({ raw: false, text: m });
    for (const seg of mid) out.push(seg);
    out.push({ raw: false, text: m });
    if (trail) out.push({ raw: true, text: trail });
  });
  return out;
}

function renderLine(segs, { inHeading = false, oneLineMode = false } = {}) {
  const { mid } = trimSegs(coalesce(segs));
  if (!mid.length) return '';
  const escaped = mid.map((seg, i) => {
    if (!seg.raw) return { raw: false, text: seg.text };
    const text = oneLineMode ? seg.text.replace(/\s+/g, ' ') : seg.text;
    const next = mid[i + 1];
    const trailHazard = Boolean(next && !next.raw && !/^[\s<>"'[\]{}|]/.test(next.text));
    return { raw: true, text: esc(text, inHeading, trailHazard) };
  });
  for (let i = 0; i < escaped.length; i++) {
    if (!escaped[i].raw) continue;
    const prev = escaped[i - 1];
    const next = escaped[i + 1];
    if (prev && !prev.raw) {
      const ch = prev.text.at(-1);
      if (MARK_CHARS.has(ch) && escaped[i].text.startsWith(ch)) escaped[i].text = `~${escaped[i].text}`;
    }
    if (next && !next.raw) {
      const ch = next.text[0];
      if (MARK_CHARS.has(ch) && escaped[i].text.endsWith(ch) && escaped[i].text.slice(0, -1).match(/~*$/)[0].length % 2 === 0) {
        escaped[i].text = `${escaped[i].text.slice(0, -1)}~${ch}`;
      }
    }
  }
  if (!oneLineMode && !inHeading && escaped[0].raw) escaped[0].text = atStart(escaped[0].text);
  return escaped.map((s) => s.text).join('');
}

const renderOneLine = (segs, inHeading = false) =>
  renderLine(segs.map((s) => (s.br ? { raw: true, text: ' ' } : s)), { inHeading, oneLineMode: true });
const renderParagraphs = (segs) =>
  join(splitParas(segs).map((p) => splitLines(p).map((l) => renderLine(l)).filter(Boolean).join('\n')));
const lines = (s) => renderParagraphs(rawSeg(s));

const BOLD = ['**'];
const bold = (s) => (nonblank(s) ? renderOneLine(markSegs(BOLD, rawSeg(oneLine(s)))) : '');
// ##code## when XWiki reads it as written, {{{code}}} when verbatim is safe, else ##escaped code##.
function mono(v, { inLink = false, inHeading = false } = {}) {
  const s = oneLine(v);
  if (s === '') return str(v) === '' ? '' : ' ';
  const re = inHeading ? MARKUP_HEADING : MARKUP;
  re.lastIndex = 0;
  const plainOk = !re.test(s);
  if (plainOk && !s.startsWith('#') && !s.endsWith('#') && !(inLink && /[~>\]|[]/.test(s))) return `##${s}##`;
  const verbatimOk = !s.includes('{{') && !s.includes('}}') && !s.startsWith('{') && !s.endsWith('}') && !(inLink && /[~>\]|[]/.test(s)) && !(inHeading && s.includes('='));
  if (verbatimOk) return `{{{${s}}}}`;
  let body = s.replace(re, tilde);
  if (body.startsWith('#')) body = `~${body}`;
  if (body.endsWith('#') && body.slice(0, -1).match(/~*$/)[0].length % 2 === 0) body = `${body.slice(0, -1)}~#`;
  return `##${body}##`;
}

/* ── inline ── */

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// XWiki 2.1 link/image references: percent-encode syntax delimiters, and escape ~ as ~~.
const encode = (u) => u.replace(/[\s[\]{}|<>"\\]/g, (ch) => encodeURIComponent(ch)).replace(/~/g, '~~');
// A link's reference and its params: another doc (./slug.json) as its page name, #id resolved to an
// explicit {{id/}} or XWiki H... heading anchor, an address encoded, a file beside the doc as attach:.
function target(href, c) {
  const url = safeUrl(href);
  if (url === null) return null;
  const doc = /^\.\/([\w-]+)\.json(?:#(.*))?$/.exec(url);
  if (doc) return `${doc[1]}${doc[2] ? `||anchor=${param(doc[2])}` : ''}`;
  if (url.startsWith('#')) {
    if (url.length <= 1) return null;
    const raw = url.slice(1);
    let decoded = raw;
    try { decoded = decodeURIComponent(raw); } catch { /* keep raw */ }
    const resolved = c?.anchors?.get(decoded) ?? c?.anchors?.get(raw) ?? decoded;
    return `||anchor=${param(resolved)}`;
  }
  return SCHEME.test(url) ? encode(url) : `attach:${encode(url.replace(/^\.\//, ''))}`;
}
// XWiki 2.1 link label escaping (XWikiSyntaxResourceRenderer.ESCAPE_LABEL): the link scanner strips one
// escape layer before parsing the label as XWiki syntax, so ~, |, [, ] and > must be escaped once more.
const escapeLinkLabel = (s) => s.replace(/[~|[\]>]/g, '~$&');
// [[words>>reference]]: words are rendered in link context so no >>, || or ]] can end the link.
function link(href, wordSegs, c) {
  const at = target(href, c);
  if (at === null) return wordSegs;
  const { lead, mid, trail } = trimSegs(coalesce(wordSegs, false));
  const rawWords = renderOneLine(mid, c?.inHeading);
  if (rawWords === '') return wordSegs;
  return [...rawSeg(lead), { raw: false, text: `[[${escapeLinkLabel(rawWords)}>>${at}]]` }, ...rawSeg(trail)];
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const [EM, U, S, SUP, SUB] = [['//'], ['__'], ['--'], ['^^'], [',,']];
const MARK_OF = { bold: BOLD, strong: BOLD, italic: EM, em: EM, underline: U, u: U, strike: S, s: S, strikethrough: S, sup: SUP, superscript: SUP, sub: SUB, subscript: SUB };

function leaf(n, c) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let url;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const name = markName(raw[i]);
    if (Object.hasOwn(MARK_OF, name)) wraps.push(MARK_OF[name]);
    else if (name === 'code') code = true;
    else if (name === 'link') { if (i === firstLink && !c.linked) url = markAttr(raw[i], 'href'); }
    else if (name === 'wikilink') text = markAttr(raw[i], 'alias') || text;
    else if (name === 'blockref') text = `^${markAttr(raw[i], 'anchor')}`;
    else if (name === 'tag') text = `#${markAttr(raw[i], 'name')}`;
    else if (name === 'valueref') text = markAttr(raw[i], 'fallback');
  }
  const inLink = Boolean(c.linked || (url !== undefined && target(url, c) !== null));
  let out = code ? emitSeg(mono(text, { inLink, inHeading: c.inHeading })) : rawSeg(text);
  for (const w of wraps) out = markSegs(w, out);
  return url === undefined ? out : link(url, out, c);
}

/** Inline content as XWiki segments, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inlineSegs(nodes, depth = 0, c = {}) {
  if (depth >= MAX_VALUE_DEPTH) return rawSeg(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return rawSeg(nodes);
  if (Array.isArray(nodes)) return unwrap(nodes).flatMap((n) => inlineSegs(n, depth + 1, c));
  if (!isMap(nodes)) return [];
  const n = nodes;
  const kids = (linked = c.linked) => inlineSegs(asList(n.children), depth + 1, linked === c.linked ? c : { ...c, linked });
  const type = str(n.type);
  if (Object.hasOwn(MARK_OF, type)) return markSegs(MARK_OF[type], kids());
  switch (type) {
    case 'text': return leaf(n, c);
    case 'code': return emitSeg(mono(codeValue(n), { inLink: c.linked, inHeading: c.inHeading }));
    case 'link': return c.linked ? kids() : link(str(n.href), kids(true), c);
    case 'hardBreak': case 'break': return emitSeg('\\\\');
    case 'wikilink': {
      const words = rawSeg((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
      return c.linked || !/^[\w-]+$/.test(str(n.target)) ? words : link(`./${str(n.target)}.json`, words, c);
    }
    case 'blockref': return rawSeg(`^${str(n.anchor)}`);
    case 'tag': return rawSeg(`#${str(n.name)}`);
    case 'chip': return rawSeg([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return rawSeg(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      if (Array.isArray(n.children)) return kids();
      const run = unknownRun(n);
      return run ? inlineSegs(run, depth + 1, c) : rawSeg(objectText(n));
    }
  }
}

/* ── anchors ── */

// Plain text of a heading's inline tree; `br` is what hardBreak/break becomes ('' for XWiki's H..., ' ' for spaced slug).
function headingPlain(nodes, br = '', depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return TOO_DEEP;
  if (typeof nodes === 'string' || typeof nodes === 'number') return norm(nodes);
  if (Array.isArray(nodes)) return unwrap(nodes).map((n) => headingPlain(n, br, depth + 1)).join('');
  if (!isMap(nodes)) return '';
  const type = str(nodes.type);
  if (type === 'hardBreak' || type === 'break') return br;
  if (type === 'code') return codeValue(nodes);
  if (type === 'text') {
    let text = leafValue(nodes);
    const raw = asList(nodes.marks);
    for (let i = raw.length - 1; i >= 0; i--) {
      const name = markName(raw[i]);
      if (name === 'wikilink') text = markAttr(raw[i], 'alias') || text;
      else if (name === 'blockref') text = `^${markAttr(raw[i], 'anchor')}`;
      else if (name === 'tag') text = `#${markAttr(raw[i], 'name')}`;
      else if (name === 'valueref') text = markAttr(raw[i], 'fallback');
    }
    return text;
  }
  if (type === 'wikilink') return (str(nodes.alias) || headingPlain(nodes.children, br, depth + 1) || str(nodes.target)).trim();
  if (type === 'blockref') return `^${str(nodes.anchor)}`;
  if (type === 'tag') return `#${str(nodes.name)}`;
  if (type === 'chip') return [str(nodes.text), str(nodes.note)].filter(Boolean).join(' — ');
  if (type === 'valueref') return typeof nodes.resolved === 'string' && nodes.resolved !== '' ? nodes.resolved : str(nodes.fallback);
  if (Array.isArray(nodes.children)) return headingPlain(nodes.children, br, depth + 1);
  const run = unknownRun(nodes);
  return run ? headingPlain(run, br, depth + 1) : objectText(nodes);
}

const XWIKI_ID_ALLOWED = /^[0-9A-Za-z:_.-]$/;
const JAVA_WS = /^[\t\n\x0B\f\r\x1C-\x1F \u1680\u2000-\u2006\u2008-\u200A\u2028\u2029\u205F\u3000]$/;
// XWiki's org.xwiki.rendering.util.IdGenerator: "H" + ASCII [0-9A-Za-z:_.-] kept, Java whitespace stripped,
// every other UTF-16 code unit upper-case hex; -1, -2 for repeats.
function xwikiHeadingId(seenXWiki, text) {
  let base = 'H';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (XWIKI_ID_ALLOWED.test(ch)) base += ch;
    else if (!JAVA_WS.test(ch)) base += text.charCodeAt(i).toString(16).toUpperCase();
  }
  let id = base;
  if (seenXWiki.used.has(id)) {
    let n = seenXWiki.next.get(base) ?? 1;
    while (seenXWiki.used.has(`${base}-${n}`)) n++;
    id = `${base}-${n}`;
    seenXWiki.next.set(base, n + 1);
  }
  seenXWiki.used.add(id);
  return id;
}

function idMacro(node) {
  const id = isMap(node) && typeof node.id === 'string' ? node.id.trim() : '';
  return id === '' ? '' : `{{id name=${macroParam(id)}/}}`;
}

/* ── blocks ── */

const RANK = { h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = RANK[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (b) => isMap(b) && (b.type === 'heading' || Object.hasOwn(RANK, b.type));
// A heading's words between as many = as its level; every = inside heading text is escaped.
function heading(b, c) {
  const t = renderOneLine(inlineSegs(body(b), 0, { ...c, inHeading: true }), true);
  const bar = '='.repeat(levelOf(b));
  return t === '' ? '' : `${bar} ${t} ${bar}`;
}

// A list whose every item is a bold term over paragraphs, as importers write a definition list: ; term and : words.
const isBoldRun = (n) => isMap(n) && (MARK_OF[str(n.type)] === BOLD || (n.type === 'text' && asList(n.marks).some((m) => MARK_OF[markName(m)] === BOLD)));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
const isDefList = (b) => isMap(b) && LIST_TYPES.includes(str(b.type)) && !isOrdered(b) && b.task !== true && asList(b.items).length > 0 && asList(b.items).every(isTerm);
function definitions(b, c) {
  return asList(b.items).flatMap((it) => [
    `; ${idMacro(it)}${oneLine(esc(inlineText(itemContent(it))))}`.trimEnd(),
    ...asList(it.children).map((k) => `: ${oneLine(block(k, { ...c, depth: c.depth + 1 }))}`.trimEnd()),
  ]);
}

// One line an item, its marker after its parents' (* for a bulleted one, 1 for a numbered one; a . whenever any level is 1):
// * 1. ** *1. 1*. *1*.; a checklist's box ☐ or ☒; an item's non-list children inside ((( ... ))) so blank lines stay intact.
function list(b, c, ordered, up = '') {
  const items = asList(b.items);
  if (!ordered && b.task !== true && items.length && items.every(isTerm)) return definitions(b, c).join('\n');
  const deeper = `${up}${ordered ? '1' : '*'}`;
  const marker = deeper.includes('1') ? `${deeper}.` : deeper;
  return items.map((it) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const prefix = `${idMacro(it)}${box}`;
    const kids = listChildren(it);
    const hasBlock = kids.some((k) => !LIST_TYPES.includes(k.type) || isDefList(k) || idMacro(k) !== '');
    if (!hasBlock) {
      const head = `${prefix}${renderOneLine(inlineSegs(itemContent(it), 0, c))}`.trimEnd();
      const out = [`${marker} ${head}`.trimEnd()];
      for (const k of kids) {
        const s = listOf(k, c, deeper);
        if (s !== '') out.push(s);
      }
      return out.join('\n');
    }
    const renderedKids = kids.map((k) => block(k, { ...c, depth: c.depth + 1 })).filter(Boolean);
    if (!renderedKids.length) return `${marker} ${`${prefix}${renderOneLine(inlineSegs(itemContent(it), 0, c))}`.trimEnd()}`.trimEnd();
    const head = prefix ? `${prefix}${renderOneLine(inlineSegs(itemContent(it), 0, c))}`.trimEnd() : renderParagraphs(inlineSegs(itemContent(it), 0, c));
    return `${marker} (((\n${join([head, ...renderedKids])}\n)))`;
  }).join('\n');
}
const isOrdered = (b) => b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';
const listOf = (b, c, up) => (c.depth + 1 >= MAX_DEPTH ? esc(TOO_DEEP) : list(b, { ...c, depth: c.depth + 1 }, isOrdered(b), up));

function closesMacro(text, macros) {
  if (/\{\{\s*\/?\s*code(?:\s|\/|\}\}|$)/i.test(text)) return true;
  if (!macros?.size) return false;
  for (const name of macros) {
    if (new RegExp(`\\{\\{\\s*/?\\s*${name}(?:\\s|/|\\}\\}|$)`, 'i').test(text)) return true;
  }
  return false;
}

// The tone as its box: note and tip as info, a warning or a loss as warning, danger as error, success as success.
const MACRO_OF = { success: 'success', warning: 'warning', loss: 'warning', danger: 'error' };
function callout(b, c) {
  const word = str(b.tone).trim().toLowerCase();
  const name = word === 'note' || word === 'tip' ? 'info' : MACRO_OF[calloutTone(b.tone)] ?? 'info';
  const open = new Set(c.macros ?? []);
  open.add(name);
  const innerCtx = { ...c, macros: open };
  const inner = join([bold(calloutLabel(b)), renderParagraphs(inlineSegs(body(b), 0, innerCtx)), blocks(isMap(b.slots) ? asList(b.slots.body) : [], innerCtx)]);
  return `{{${name}}}\n${inner}\n{{/${name}}}`;
}
// Each line after a >, its source after a dash on the last.
function quote(b, c, cite = nonblank(fieldOf(b, 'cite'))) {
  const words = join([renderParagraphs(inlineSegs(body(b), 0, c)), cite && `— ${esc(oneLine(cite))}`], '\n');
  return words === '' ? '' : words.split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
}
// [[image:src||alt="alt"]]: an address as is, a file beside the doc by its name.
function image(b) {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const alt = oneLine(str(b.alt));
  if (url === null || url.startsWith('#')) return lines(alt);
  return `[[image:${encode(url.replace(/^\.\//, ''))}${alt ? `||alt=${param(alt)}` : ''}]]`;
}
function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return join([block(b.child, { ...c, depth: c.depth + 1 }), lines(oneLine(str(b.caption)))]);
  return join([isMap(b.child) ? blocks([b.child], c) : '', nonblank(b.caption) ? renderOneLine(markSegs(EM, rawSeg(oneLine(str(b.caption))))) : '']);
}
// |= head cells, then | body cells; a cell's | is escaped text.
function table(b, c) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b, c);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r, bar) => Array.from({ length: n }, (_, j) => `${bar} ${renderOneLine(inlineSegs(cellContent(r[j] ?? ''), 0, c))}`.trimEnd()).join(' ');
  return [...(head.length ? [row(head, '|=')] : []), ...cells.map((r) => row(r, '|'))].join('\n');
}
// {{code language="x"}} … {{/code}}, the source as written; a source holding {{code}}/{{/code}} or an enclosing callout macro is escaped text.
function code(b, c) {
  const text = norm(codeSource(b)).replace(/\n+$/, '').replace(/^\n+/, '');
  if (text.trim() === '') return '';
  if (closesMacro(text, c?.macros)) return text.split('\n').map((l, i, arr) => atStart(esc(l, false, i + 1 < arr.length))).join('\\\\\n');
  const lang = str(fieldOf(b, 'lang')).trim();
  return `{{code${/^[\w+#.-]+$/.test(lang) ? ` language=${macroParam(lang)}` : ''}}}\n${text}\n{{/code}}`;
}
function steps(b, c) {
  const kept = asList(b.steps)
    .filter(isMap)
    .map((s) => ({ title: str(s.title), blocks: asList(itemOf(s, 'steps.steps[]', 'blocks')) }))
    .filter((s) => s.title !== '' || s.blocks.length);
  return kept.map((s) => {
    const title = bold(s.title);
    const inner = blocks(s.blocks, c);
    if (inner === '') return title ? `1. ${title}` : '';
    return `1. (((\n${join([title, inner])}\n)))`;
  }).filter(Boolean).join('\n');
}
const noteList = (notes) => (notes.some(Boolean) ? notes.map((t) => `1. ${t ? esc(t) : '—'}`).join('\n') : '');
const notesOf = (b) => asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
const footnote = (b, c) => (b === c.notesBlock ? '' : noteList(notesOf(b)));
// Another block: its plain text as paragraphs, each equation in it kept as its TeX in code.
const fallback = (b, c) => heldText(b, (t) => lines(t), mono, c?.depth ?? 0);
const toc = (b) => `{{toc${Number.isSafeInteger(b.depth) && b.depth >= 1 && b.depth <= 6 ? ` depth="${b.depth}"` : ''}/}}`;

const HANDLERS = {
  heading,
  h1: heading,
  h2: heading,
  h3: heading,
  paragraph: (b, c) => renderParagraphs(inlineSegs(body(b), 0, c)),
  ingress: (b, c) => renderParagraphs(inlineSegs(body(b), 0, c)),
  blockquote: (b, c) => quote(b, c),
  quote: (b, c) => quote(b, c),
  pullquote: (b, c) => quote(b, c, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, isOrdered(b))])),
  callout,
  code,
  'code-tabs': (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code({ type: 'code', value: str(itemOf(t, 'code-tabs.tabs[]', 'value')), lang: str(t.language) }, c)]))),
  equation: (b, c) => (b.display === true ? code({ type: 'code', value: str(b.tex).trim() }, c) : mono(str(b.tex).trim())),
  section: (b, c) => join([bold(b.title), blocks(asList(b.blocks), c)]),
  columns: (b, c) => blocks(asList(b.columns).flatMap((col) => asList(col)), c),
  steps,
  // An expandable's summary, and each tab's label, in bold over its blocks.
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  toc,
  divider: () => '----',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  try {
    const out = (Object.hasOwn(HANDLERS, str(b.type)) ? HANDLERS[str(b.type)] : fallback)(b, c).trimEnd().replace(/^\n+/, '');
    if (out === '') return '';
    const anchorMacro = idMacro(b);
    return anchorMacro ? `${anchorMacro}\n${out}` : out;
  } catch {
    return '';
  }
}
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1 })));

function collectAnchors(all, titleText, notesBlock) {
  const anchors = new Map();
  const seenStrict = new Set();
  const nextStrict = new Map();
  const seenSpaced = new Set();
  const nextSpaced = new Map();
  const seenXWiki = { used: new Set(), next: new Map() };

  const titleXid = titleText ? xwikiHeadingId(seenXWiki, titleText) : '';

  const recordId = (id) => {
    const clean = typeof id === 'string' ? id.trim() : '';
    if (clean !== '' && !anchors.has(clean)) anchors.set(clean, clean);
  };

  const walk = (list, depth) => {
    if (depth >= MAX_DEPTH) return;
    for (const b of asList(list)) {
      if (!isMap(b) || b === notesBlock) continue;
      const explicit = typeof b.id === 'string' ? b.id.trim() : '';
      if (isHeading(b)) {
        const strictText = oneLine(headingPlain(body(b), ''));
        const spacedText = oneLine(headingPlain(body(b), ' '));
        if (strictText === '' && spacedText === '') continue;
        const xid = xwikiHeadingId(seenXWiki, strictText);
        const strictAnchor = anchor(seenStrict, explicit, strictText, nextStrict);
        const spacedAnchor = anchor(seenSpaced, explicit, spacedText, nextSpaced);
        const targetId = explicit || xid;
        if (!anchors.has(strictAnchor)) anchors.set(strictAnchor, targetId);
        if (!anchors.has(spacedAnchor)) anchors.set(spacedAnchor, targetId);
        if (explicit && !anchors.has(explicit)) anchors.set(explicit, explicit);
      } else {
        const type = str(b.type);
        if (LIST_TYPES.includes(type)) {
          const items = asList(b.items);
          if (items.length) recordId(explicit);
          for (const it of items) {
            if (isMap(it)) recordId(it.id);
            walk(listChildren(it), depth + 1);
          }
        } else {
          recordId(explicit);
          if (type === 'callout') {
            walk(isMap(b.slots) ? b.slots.body : [], depth + 1);
          } else if (type === 'section') {
            walk(b.blocks, depth + 1);
          } else if (type === 'steps') {
            for (const s of asList(b.steps)) if (isMap(s)) walk(itemOf(s, 'steps.steps[]', 'blocks'), depth + 1);
          } else if (type === 'columns') {
            for (const col of asList(b.columns)) walk(col, depth + 1);
          } else if (type === 'expandable') {
            walk(fieldOf(b, 'blocks'), depth + 1);
          } else if (type === 'tabs') {
            for (const t of asList(b.tabs)) if (isMap(t)) walk(t.blocks, depth + 1);
          } else if (type === 'figure' && isMap(b.child)) {
            walk([b.child], depth + 1);
          }
        }
      }
    }
  };

  walk(all, 0);
  if (titleText) {
    const s = slug(titleText);
    if (s && !anchors.has(s)) anchors.set(s, titleXid);
  }
  return anchors;
}

/** The document as XWiki 2.1: the title as a level 1 heading (none when the first heading says it), the blocks, then the doc's notes. */
export function toXWiki(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  const notesBlock = all.find((b) => isMap(b) && b.type === 'footnote');
  const titleText = named && !said ? named : '';
  const anchors = collectAnchors(all, titleText, notesBlock);
  const c = { depth: 0, notesBlock, anchors };
  const title = titleText ? heading({ type: 'heading', level: 1, content: [{ type: 'text', value: titleText }] }, c) : '';
  const out = join([title, ...all.map((b) => block(b, c)), notesBlock ? noteList(notesOf(notesBlock)) : '']);
  return out === '' ? '' : `${out}\n`;
}

export const writer = {
  order: 234,
  format: {
    // Not a playground tab yet.
    name: 'xwiki', writer: '@portable-doc/text toXWiki', about: 'XWiki 2.1 syntax, the text of a page in an XWiki space', key: 'xwiki', ending: 'xwiki', mcp: true, options: [], flags: [],
    write: (doc) => toXWiki(doc),
  },
  registry: [
    // XWiki 2.1: its ~ escapes part markup, never words.
    { order: 219, name: 'XWiki', package: '@portable-doc/text', export: 'toXWiki', writes: 'xwiki', write: (blocks) => ({ output: toXWiki(blocks) }) },
  ],
};

// Where no writers-keep test has an XWiki reader yet, it is unread and packages/text/xwiki-writer.test.mjs pins the form.
const PINNED = (what) => `no XWiki reader here yet: packages/text/xwiki-writer.test.mjs pins its ${what}`;
// Blocks XWiki has no form for keep their words as paragraphs.
const PLAIN = (what) => `XWiki has no form for ${what} here: written as its plain text, its words kept as paragraphs`;

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  XWiki: {
    anchors: { noAnchors: 'no XWiki anchor reader in writers-keep-anchors yet: packages/text/xwiki-writer.test.mjs pins {{id/}} and H... heading anchors' },
    'block-coverage': {
      excused: [['toc', 'XWiki builds a contents list from the page\'s own headings: {{toc/}} stands where the block does, and its stored entries are left to it']],
    },
    'block-ids': { noAnchors: 'no XWiki anchor reader in writers-keep-block-ids yet: packages/text/xwiki-writer.test.mjs pins {{id/}} block anchors' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ({{code language="x"}} … {{/code}}, the source as written)') },
    'code-tabs': { unread: PINNED('code, where each code tab is its label in bold over its {{code}} block') },
    diagrams: { unread: PLAIN('a diagram') },
    embeds: { unread: PLAIN('an embed') },
    equations: { unread: PINNED("math: a displayed equation's TeX in a {{code}} block, an inline one's in ##code##") },
    escape: { unread: PINNED('escapes (a ~ before each character XWiki would read as markup)') },
    expandables: { unread: PINNED('expandables (the summary in bold over its blocks; XWiki text cannot fold, so open is not kept)') },
    footnotes: { unread: PINNED('footnotes (each marker as typed, the notes as a numbered list at the end)') },
    images: { unread: PINNED('images ([[image:src||alt="alt"]], a file beside the doc by its name)') },
    'item-blocks': { unread: PINNED('lists, where a block under an item is wrapped in ((( ... )))') },
    'link-words': { unread: PINNED("links: a link's words are shown inside [[words>>reference]], with no title") },
    lists: { unread: PINNED('lists (* and 1. nested by repeat, ; term and : words, ☐ and ☒ boxes; a start other than 1 is not kept)') },
    marks: { unread: PINNED('marks (** // __ -- ## ^^ and ,,)') },
    meta: { noPlace: "an XWiki page's history holds who wrote it and when; its syntax has no header for it" },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its meaning' } },
    quotes: { unread: PINNED('quotes (> lines, the source after a dash on the last)') },
    spans: { unread: 'an XWiki table written here has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PLAIN('a stat') },
    steps: { unread: 'XWiki numbers every ordered item with 1. (no 2. or 3. in source): packages/text/xwiki-writer.test.mjs pins its steps' },
    terminal: { unread: PLAIN('a terminal') },
    title: { unread: PINNED('title (a level 1 heading, unless the first heading says it); XWiki text has no place for a language') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['mode', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['role', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
