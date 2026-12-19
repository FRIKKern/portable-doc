// SPDX-License-Identifier: Apache-2.0
// render --format pmwiki: a doc as PmWiki page text, to paste into a school, club or project wiki.
// Its row of the render formats and its writer in the registry; the writer is here too. (:title:)
// from the doc's title, then ! to !!!!!! headings; '''bold''', ''italic'', @@code@@, {+underline+},
// {-strike-}, '^sup^' and '_sub_'; [[address | words]] links and [[slug | words]] for another doc;
// Attach:name for a local image and the address for a remote one, its alt in a ''caption'' line under
// it; * and # lists nested by repeat; :term:definition; || tables with ||! head cells; [@ … @] code;
// -> lines for quotes; >>tone<< … >><< for callouts; ---- for a divider. Doc text goes through one
// escape, esc: each run of PmWiki markup in it is wrapped in [= =], so it stays text.
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { calloutLabel, calloutTone } from '../callout-tone.js';
import { fieldOf, itemOf } from '../read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from '../confluence.js';

// Markup anywhere in a line ({ } < > | % ~ \ `, '' and @@, '^ ^' '_ _' '+ +' '- -', an entity,
// a directive's (: :), a bracket that opens or ends [[ [= [@ [+ [-), with the marks that join a
// run's last character, so no cluster is cut.
const MARKUP = /(?:[{}<>|%~\\`]|''+|@@+|'[\^_+-]|[\^_+-]'|&(?=#?\w+;)|\(:|:\)|\[[[=@+-]|[\]=@+-]\])+[\p{M}\u200c\u200d\ufe0e\ufe0f]*/gu;
// Bare addresses and Attach: names can become links or inline images even without bracket markup.
// The importer reads one after any code unit that is not a letter or digit (_ and an astral letter's
// low surrogate included), so every one is escaped, wherever it starts.
const BARE_URL = /(?:https?|ftp):\/\/[^\s<>"'[\]{}|]+/;
const BARE_ATTACH = /Attach:[^\s<>"'[\]{}|]+/;
// A [ just before a run, or a ] just after it, joins the run: left out, it meets the run's [= or =]
// as [[ or ]], and the importer reads a link there.
const PROSE_MARKUP = new RegExp(`\\[?(?:${BARE_URL.source}|${BARE_ATTACH.source}|${MARKUP.source})\\]?`, 'giu');
// A bare address's scheme or an Attach: left at the end of a run, with no name yet: the run after it
// (@@code@@, '''bold''', a \\\\ break, ...) would be read as its name. Escaped there as one piece, with a [
// just before it, as PROSE_MARKUP escapes a whole one.
const OPEN_PREFIX = /\[?(?:(?:https?|ftp):\/\/|Attach:)$/iu;
const LINE_MARK = /^([!*#:]+|-+[<>]|-{4,})/gm;
const COMBINING = /^[\p{M}\u200c\u200d\ufe0e\ufe0f]$/u;
const norm = (s) => str(s).replace(/\r\n?/g, '\n');
// [= =] ends at the first =]: a run holding one is cut there into two.
const keep = (r) => r.split(/(?<==)(?=\])/).map((x) => `[=${x}=]`).join('');
const starts = (s) => s.replace(LINE_MARK, (m) => keep(m));
/** Text as PmWiki shows it as written: the one escape every word of the doc goes through. */
const esc = (s, whole = true) => {
  const out = norm(s).replace(PROSE_MARKUP, keep);
  return whole ? starts(out) : out;
};
// Protect a single leading or trailing character (with any combining marks) from merging with an
// adjacent delimiter, without re-escaping an existing [=...=] boundary.
function escStart(s, chars) {
  if (s === '' || !chars.includes(s[0]) || (s[0] === '[' && s[1] === '=')) return s;
  let i = 1;
  while (i < s.length) {
    const ch = String.fromCodePoint(s.codePointAt(i));
    if (!COMBINING.test(ch)) break;
    i += ch.length;
  }
  return keep(s.slice(0, i)) + s.slice(i);
}
function escEnd(s, chars) {
  let i = s.length;
  while (i > 0) {
    const lo = s.charCodeAt(i - 1);
    const step = lo >= 0xdc00 && lo <= 0xdfff && i >= 2 && s.charCodeAt(i - 2) >= 0xd800 && s.charCodeAt(i - 2) <= 0xdbff ? 2 : 1;
    if (!COMBINING.test(s.slice(i - step, i))) break;
    i -= step;
  }
  if (i === 0 || !chars.includes(s[i - 1])) return s;
  if (s[i - 1] === ']' && s[i - 2] === '=') return s;
  return s.slice(0, i - 1) + keep(s.slice(i - 1));
}
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
// Written inline markup on one line: a forced break (\\ at a line's end) becomes a space.
const flat = (s) => oneLine(norm(s).replace(/\\\\\n/g, ' '));
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// Inline content as one paragraph: its lines trimmed (a line opening with a space is preformatted), a blank one dropped.
const para = (s) => starts(norm(s).split('\n').map((l) => l.trim()).filter(Boolean).join('\n'));
const lines = (s) => join(norm(s).split(/\n[ \t]*\n\s*/).map(para));

const M_BOLD = 1, M_ITALIC = 2, M_UNDER = 4, M_STRIKE = 8, M_SUP = 16, M_SUB = 32, M_CODE = 64;
const BOLD = ["'''", "'''"], ITALIC = ["''", "''"], BOLD_ITALIC = ["'''''", "'''''"];
const UNDER = ['{+', '+}'], STRIKE = ['{-', '-}'], SUP = ["'^", "^'"], SUB = ["'_", "_'"];
const MARK_BIT = {
  bold: M_BOLD, strong: M_BOLD,
  italic: M_ITALIC, em: M_ITALIC, var: M_ITALIC,
  underline: M_UNDER, u: M_UNDER,
  strike: M_STRIKE, s: M_STRIKE, strikethrough: M_STRIKE,
  sup: M_SUP, superscript: M_SUP,
  sub: M_SUB, subscript: M_SUB,
};

// Canonical nesting order (innermost to outermost) so quote delimiters never merge:
// code (@@) -> bold/italic (''' / '' / ''''') -> sup/sub ('^ / '_) -> underline/strike ({+ / {-).
function wrapsOf(mask) {
  const out = [];
  if ((mask & (M_BOLD | M_ITALIC)) === (M_BOLD | M_ITALIC)) out.push(BOLD_ITALIC);
  else if (mask & M_BOLD) out.push(BOLD);
  else if (mask & M_ITALIC) out.push(ITALIC);
  if (mask & M_SUP) out.push(SUP);
  if (mask & M_SUB) out.push(SUB);
  if (mask & M_UNDER) out.push(UNDER);
  if (mask & M_STRIKE) out.push(STRIKE);
  return out;
}

function wrapOne(wraps, s, protectInner) {
  const core = s.trim();
  if (!wraps.length || core === '') return s;
  const lead = s.length - s.trimStart().length;
  let inner = core;
  if (protectInner) {
    const [open, close] = wraps[0];
    if (open.endsWith("'")) inner = escStart(inner, "'^_+-");
    else if (open.endsWith('^') || open.endsWith('_')) inner = escStart(inner, "'");
    else if (open.endsWith('+') || open.endsWith('-')) inner = escStart(inner, "']");
    if (close.startsWith("'")) inner = escEnd(inner, "'^_+-");
    else if (close.startsWith('^') || close.startsWith('_')) inner = escEnd(inner, "'");
    else if (close.startsWith('+') || close.startsWith('-')) inner = escEnd(inner, "'[");
  }
  for (const [open, close] of wraps) {
    const pmOpen = open.endsWith('+') || open.endsWith('-');
    const pmClose = close.startsWith('+') || close.startsWith('-');
    const pre = pmOpen && (inner.startsWith("'") || inner.startsWith(']')) ? '[==]' : '';
    const post = pmClose && (inner.endsWith("'") || inner.endsWith('[')) ? '[==]' : '';
    inner = `${open}${pre}${inner}${post}${close}`;
  }
  return `${s.slice(0, lead)}${inner}${s.slice(lead + core.length)}`;
}

// Render a text run with its mark bitmask; line-scoped marks close before \n and reopen after it.
function renderText(text, mask) {
  const t = norm(text);
  if (mask & M_CODE) {
    const s = oneLine(t);
    if (s === '') return t === '' ? '' : ' ';
    const lead = /^\s/.test(t) ? ' ' : '';
    const trail = /\s$/.test(t) ? ' ' : '';
    const inner = escEnd(escStart(s.replace(MARKUP, keep), '@]'), '@[');
    return `${lead}${wrapOne(wrapsOf(mask), `@@${inner}@@`, false)}${trail}`;
  }
  const escaped = esc(t, false);
  const wraps = wrapsOf(mask);
  if (!wraps.length) return escaped;
  return escaped.split('\n').map((l) => wrapOne(wraps, l, true)).join('\n');
}

const bold = (s) => (nonblank(s) ? renderText(oneLine(s), M_BOLD) : '');
const italic = (s) => (nonblank(s) ? renderText(oneLine(s), M_ITALIC) : '');
// An address as one word PmWiki reads to its end: spaces, quotes, brackets, bars, and @@ runs (which
// PmWiki parses as inline code before links) percent-encoded; a single @ stays readable.
const addr = (u) =>
  u
    .replace(/[\s"'<>{}|\\^`()[\]]/gu, (c) => (c.charCodeAt(0) < 128 ? `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}` : encodeURIComponent(c)))
    .replace(/@{2,}/g, (m) => '%40'.repeat(m.length));
// A page name: letters, digits, spaces and . _ / # - only.
const slug = (s) => oneLine(str(s).replace(/[^\p{L}\p{N} ._/#-]+/gu, ' '));

/* ── inline ── */

// A link's words as its [[target | words]] second part: words that are a lone + go in [= =], since
// PmWiki (and the import) reads [[target | +]] as the target's title, not the words +.
const linkWords = (label) => (label.trim() === '+' ? label.replace('+', keep('+')) : escEnd(label, ']'));

// [[page | label]]; an empty page or a bare #anchor (which PmWiki reads as an invisible anchor
// definition) is written as its label alone.
function docLinkRaw(page, label, same = false, mask = 0) {
  if (page === '' || page.startsWith('#')) return label;
  const safe = linkWords(label);
  if (safe === '') return wrapOne(wrapsOf(mask), `[[${page}]]`, false);
  return same ? `[[${page}]]` : `[[${page} | ${safe}]]`;
}
// [[address | label]]; a section of this doc or a refused address is its words alone; ./other.json is the doc other.
function linkRaw(url, label, raw = null, mask = 0) {
  if (url === null || /^[#?]/.test(url)) return label;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) {
    const page = slug(url.replace(/[?#].*$/s, '').split('/').pop().replace(/\..*$/s, ''));
    return docLinkRaw(page, label, mask === 0 && (raw ?? label) === page, mask);
  }
  const safe = linkWords(label);
  if (safe === '') return wrapOne(wrapsOf(mask), `[[${addr(url)}]]`, false);
  return mask === 0 && (raw ?? label) === url ? `[[${addr(url)}]]` : `[[${addr(url)} | ${safe}]]`;
}
const inlineMath = (tex) => renderText(tex, M_CODE);

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));

function flattenLeaf(n, linked, inherited, out) {
  let value = leafValue(n);
  let mask = inherited;
  let url;
  let page;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    const name = markName(m);
    if (Object.hasOwn(MARK_BIT, name)) mask |= MARK_BIT[name];
    else if (name === 'code') mask |= M_CODE;
    else if (name === 'link') { if (i === firstLink && !linked) url = markAttr(m, 'href'); }
    else if (name === 'wikilink') { value = markAttr(m, 'alias') || value; if (!linked) page = slug(markAttr(m, 'target')); }
    else if (name === 'blockref') value = `^${markAttr(m, 'anchor')}`;
    else if (name === 'tag') value = `#${markAttr(m, 'name')}`;
    else if (name === 'valueref') value = markAttr(m, 'fallback');
  }
  if (url !== undefined) {
    const safe = safeUrl(url);
    if (safe === null || /^[#?]/.test(safe)) return void out.push({ kind: 'text', text: value, m: mask });
    const words = oneLine(value);
    const label = renderText(words, mask);
    return void out.push({ kind: 'raw', out: linkRaw(safe, label, words, mask) });
  }
  if (page !== undefined) {
    if (page === '' || page.startsWith('#')) return void out.push({ kind: 'text', text: value, m: mask });
    const words = oneLine(value);
    const label = renderText(words, mask);
    return void out.push({ kind: 'raw', out: docLinkRaw(page, label, mask === 0 && words === page, mask) });
  }
  out.push({ kind: 'text', text: value, m: mask });
}

function flatten(nodes, depth, linked, mask, out) {
  if (depth >= MAX_VALUE_DEPTH) return void out.push({ kind: 'text', text: TOO_DEEP, m: mask });
  if (typeof nodes === 'string' || typeof nodes === 'number') return void out.push({ kind: 'text', text: str(nodes), m: mask });
  if (Array.isArray(nodes)) {
    for (const n of unwrap(nodes)) flatten(n, depth + 1, linked, mask, out);
    return;
  }
  if (!isMap(nodes)) return;
  const n = nodes;
  const type = str(n.type);
  if (Object.hasOwn(MARK_BIT, type)) return void flatten(asList(n.children), depth + 1, linked, mask | MARK_BIT[type], out);
  switch (type) {
    case 'text': return void flattenLeaf(n, linked, mask, out);
    case 'code': return void out.push({ kind: 'text', text: codeValue(n), m: mask | M_CODE });
    case 'hardBreak': case 'break': return void out.push({ kind: 'break' });
    case 'link': {
      const safe = linked ? null : safeUrl(str(n.href));
      if (safe === null || /^[#?]/.test(safe)) return void flatten(asList(n.children), depth + 1, true, mask, out);
      const label = flat(inline(asList(n.children), depth + 1, true, mask));
      return void out.push({ kind: 'raw', out: linkRaw(safe, label, null, mask) });
    }
    case 'wikilink': {
      const page = slug(n.target);
      const alias = str(n.alias).trim();
      const children = asList(n.children);
      if (linked || page === '' || page.startsWith('#')) {
        if (alias) return void out.push({ kind: 'text', text: alias, m: mask });
        if (children.length) return void flatten(children, depth + 1, true, mask, out);
        return void out.push({ kind: 'text', text: str(n.target).trim(), m: mask });
      }
      let label = '';
      let same = false;
      if (alias) {
        const words = oneLine(alias);
        label = renderText(words, mask);
        same = mask === 0 && words === page;
      } else if (children.length) {
        label = flat(inline(children, 0, true, mask));
        same = label === page;
      } else {
        const words = oneLine(n.target);
        label = renderText(words, mask);
        same = mask === 0 && words === page;
      }
      return void out.push({ kind: 'raw', out: docLinkRaw(page, label, same, mask) });
    }
    case 'blockref': return void out.push({ kind: 'text', text: `^${str(n.anchor)}`, m: mask });
    case 'tag': return void out.push({ kind: 'text', text: `#${str(n.name)}`, m: mask });
    case 'chip': return void out.push({ kind: 'text', text: [str(n.text), str(n.note)].filter(Boolean).join(' — '), m: mask });
    case 'valueref': return void out.push({ kind: 'text', text: typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback), m: mask });
    default: {
      const run = unknownRun(n);
      if (run) flatten(run, depth + 1, linked, mask, out);
      else out.push({ kind: 'text', text: objectText(n), m: mask });
    }
  }
}

/** Inline content as PmWiki, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false, mask = 0) {
  const rawTokens = [];
  flatten(nodes, depth, linked, mask, rawTokens);
  // Drop empty tokens and merge adjacent text runs sharing the same mark bitmask so cross-leaf
  // sequences (directives, HTML entities, quotes, @) are escaped as one piece and identical marks merge.
  const merged = [];
  for (const tok of rawTokens) {
    if (tok.kind === 'text') {
      if (tok.text === '') continue;
      const prev = merged.at(-1);
      if (prev && prev.kind === 'text' && prev.m === tok.m) prev.text += tok.text;
      else merged.push({ ...tok });
    } else if (tok.kind === 'raw') {
      if (tok.out !== '') merged.push(tok);
    } else {
      merged.push(tok);
    }
  }
  // A break at the end, blank words after it or not, would write \\ at the end of the block's last line,
  // where PmWiki joins the next line to it: the blank line, then the next block. It is left out.
  for (let i = merged.length - 1; i >= 0; i--) {
    const tok = merged[i];
    if (tok.kind === 'break') merged.length = i;
    else if (tok.kind !== 'text' || tok.text.trim() !== '') break;
  }
  const parts = merged.map((tok) => {
    if (tok.kind === 'break') return { out: '\\\\\n', plain: false };
    if (tok.kind === 'raw') return { out: tok.out, plain: false };
    const out = renderText(tok.text, tok.m);
    return { out, plain: tok.m === 0 || out.trim() === '' };
  }).filter((p) => p.out !== '');

  for (let i = 1; i < parts.length; i++) {
    const prev = parts[i - 1];
    const next = parts[i];
    if (/^\S/u.test(next.out)) prev.out = prev.out.replace(OPEN_PREFIX, keep);
    if (next.plain) {
      const a = prev.out.at(-1);
      if (a === "'") next.out = escStart(next.out, "'^_+-");
      else if (a === '@') next.out = escStart(next.out, '@]');
      else if (a === ']') next.out = escStart(next.out, ']');
    } else if (prev.plain) {
      const b = next.out[0];
      if (b === "'") prev.out = escEnd(prev.out, "'^_+-");
      else if (b === '@') prev.out = escEnd(prev.out, '@[');
      else if (b === '[') prev.out = escEnd(prev.out, '[');
    } else {
      const a = prev.out.at(-1);
      const b = next.out[0];
      if ((a === "'" && b === "'") || (a === '@' && b === '@')) prev.out += '[==]';
    }
  }
  return parts.map((p) => p.out).join('');
}

/* ── blocks ── */

const RANK = { h1: 1, h2: 2, h3: 3 };
function rankOf(b) {
  const n = RANK[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 ? Math.min(n, 6) : 2;
}
// ! to !!!!!!, by level; inside another block, its words in bold.
function heading(b, c) {
  const words = flat(inline(body(b), 0, false, c.depth > 0 ? M_BOLD : 0));
  if (words === '') return '';
  return c.depth > 0 ? words : `${'!'.repeat(rankOf(b))} ${words}`;
}

// A list whose every item is a non-blank bold term over paragraphs, as importers write a definition list.
const isBoldRun = (n) => isMap(n) && (MARK_BIT[str(n.type)] === M_BOLD || (n.type === 'text' && asList(n.marks).some((m) => MARK_BIT[markName(m)] === M_BOLD)));
const isTerm = (it) => isMap(it) && asList(itemContent(it)).length === 1 && isBoldRun(asList(itemContent(it))[0]) && nonblank(inlineText(itemContent(it))) !== '' && asList(it.children).length > 0 && asList(it.children).every((k) => isMap(k) && k.type === 'paragraph');
// A colon in a term would end it; a trailing ( would open (: with the delimiter colon.
const term = (s) => escEnd(oneLine(s).split(':').map((x) => esc(x, false)).join('[=:=]'), '(');
// A block child that carries its own PmWiki block syntax (table, code block, quote, divider, div, or multiple paragraphs).
const BLOCK_CHILD = /(?:^|\n)(?:\|\||\[@|->|----|>>|\(:div\d* )|^\s*$/m;

// * or # items, nested by repeating the marks; inline children continue on a \\ line, block children keep their structure.
function list(b, c, ordered, depth = 1) {
  const items = asList(b.items);
  if (!items.length) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  if (!ordered && b.task !== true && items.every(isTerm)) {
    // PmWiki counts the colons as list depth and keeps the ancestor lists open.
    const mark = ':'.repeat(depth);
    return items.map((it) => {
      const def = asList(it.children)
        .map((k) => (c.depth + 1 >= MAX_DEPTH ? esc(TOO_DEEP) : flat(inline(body(k)))))
        .filter(Boolean)
        .join(' ');
      return `${mark}${term(inlineText(itemContent(it)))}:${escStart(def, ')')}`.trimEnd();
    }).join('\n');
  }
  const mark = (ordered ? '#' : '*').repeat(depth);
  const built = items.map((it) => {
    const box = b.task === true ? (isMap(it) && it.checked === true ? '☒ ' : '☐ ') : '';
    const words = para(inline(itemContent(it))).replace(/(?<!\\\\)\n/g, ' ');
    const parts = [{ text: `${mark} ${box}${words}`.trimEnd(), block: false }];
    for (const k of asList(listChildren(it))) {
      const kid = { ...c, depth: c.depth + 1 };
      if (isMap(k) && LIST_TYPES.includes(str(k.type))) {
        const sub = list(k, kid, k.ordered === true || k.type === 'ordered-list' || k.type === 'numbered_list', depth + 1);
        if (sub) {
          const lastLine = sub.split('\n').at(-1) ?? '';
          parts.push({ text: sub, block: false, endsBlock: BLOCK_CHILD.test(lastLine) || lastLine === '@]' });
        }
      } else {
        const more = block(k, kid);
        if (!more) continue;
        if (BLOCK_CHILD.test(more)) parts.push({ text: more, block: true, endsBlock: true });
        else {
          const last = parts.at(-1);
          if (!last.block && !last.endsBlock) last.text += `\\\\\n${more}`;
          else parts.push({ text: more, block: true, endsBlock: true });
        }
      }
    }
    let text = '';
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) text += parts[i - 1].block || parts[i - 1].endsBlock || parts[i].block ? '\n\n' : '\n';
      text += parts[i].text;
    }
    const tail = parts.at(-1);
    return { text, endsBlock: tail.block || tail.endsBlock === true };
  });
  let out = '';
  let prevBlock = false;
  for (const item of built) {
    if (!item.text) continue;
    if (out !== '') out += prevBlock ? '\n\n' : '\n';
    out += item.text;
    prevBlock = item.endsBlock;
  }
  return out;
}

// -> before each line; a quote's source on a — line last. Trailing \\ from hardBreak is stripped
// so it cannot continue onto the next -> and make -> appear as literal text.
const indented = (s) =>
  norm(s)
    .split('\n')
    .map((l) => l.trim().replace(/\\\\$/, '').trimEnd())
    .filter(Boolean)
    .map((l) => `->${l}`)
    .join('\n');
const quote = (b, cite = nonblank(fieldOf(b, 'cite'))) => indented(join([para(inline(body(b))), cite ? `— ${esc(oneLine(cite), false)}` : ''], '\n'));
// >>tone<< … >><< at the top level, and PmWiki numbered (:divN class=tone:) … (:divNend:) inside
// another callout (unnumbered >>tone<< divs cannot nest in PmWiki without closing the outer div);
// inside other blocks without a div wrapper.
function callout(b, c) {
  const level = c.calloutDepth ?? 0;
  const inside = join([bold(calloutLabel(b)), para(inline(body(b))), ...asList(isMap(b.slots) ? b.slots.body : []).map((k) => block(k, { ...c, depth: c.depth + 1, calloutDepth: level + 1 }))]);
  if (inside === '') return '';
  const tone = calloutTone(b.tone);
  if (level > 0) return `(:div${level} class=${tone}:)\n${inside}\n(:div${level}end:)`;
  return c.depth > 0 ? inside : `>>${tone}<<\n${inside}\n>><<`;
}

// [@ … @], the source as written but for a @] that would end it, spaced; PmWiki's code has no language.
function code(source) {
  let src = norm(source);
  let end = src.length;
  while (end > 0 && src.charCodeAt(end - 1) === 10) end--;
  if (end !== src.length) src = src.slice(0, end);
  return src.trim() === '' ? '' : `[@\n${src.replace(/@\]/g, '@ ]')}\n@]`;
}
function equation(b) {
  const tex = str(b.tex).trim();
  return tex === '' ? '' : b.display === true ? code(tex) : inlineMath(tex);
}

// Attach:name for a local file (its name, characters an upload name refuses dropped), the address for a
// remote one; the alt, then a caption, each in a ''caption'' line under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const remote = url !== null && /^[a-z][a-z0-9+.-]*:/i.test(url);
  const name = url === null || remote ? '' : url.replace(/[?#].*$/s, '').split('/').pop().replace(/[^\w.-]+/g, '');
  const words = [oneLine(b.alt), oneLine(caption)].filter(Boolean);
  if (!remote && name.replace(/\./g, '') === '') return lines(esc(words.join('\n\n')));
  return [remote ? addr(url) : `Attach:${name}`, ...words.map((w) => italic(w))].join('\\\\\n');
}
function figure(b, c) {
  const cap = oneLine(b.caption);
  if (isMap(b.child) && c.depth + 1 < MAX_DEPTH) {
    if (b.child.type === 'image') return image(b.child, str(b.caption));
    if (b.child.type === 'table' && tableParts(b.child) !== null) return table(b.child, str(b.caption));
  }
  return join([isMap(b.child) ? block(b.child, { ...c, depth: c.depth + 1 }) : '', cap && italic(cap)]);
}

// || border=1, then a row a line: ||!cell for a head cell, ||cell for a body one; a caption in a ''caption'' line under it.
function table(b, caption = '') {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  // A body cell opening with ! would be a head cell.
  const cell = (x) => flat(inline(cellContent(x ?? ''))).replace(/^!/, '[=!=]');
  const row = (r, h) => `${Array.from({ length: n }, (_, j) => `||${h}${cell(r[j])} `).join('')}||`;
  const cap = oneLine(caption);
  return [`|| border=1`, ...(head.length ? [row(head, '!')] : []), ...cells.map((r) => row(r, '')), ...(cap ? [italic(cap)] : [])].join('\n');
}

// Another block: its plain text as paragraphs, each equation in it kept as @@code@@.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), inlineMath);
const kids = (list, c) => asList(list).map((k) => block(k, { ...c, depth: c.depth + 1 }));

const HANDLERS = {
  ...Object.fromEntries(['heading', 'h1', 'h2', 'h3'].map((t) => [t, heading])),
  paragraph: (b) => para(inline(body(b))),
  ingress: (b) => para(inline(body(b))),
  eyebrow: (b) => para(inline(body(b))),
  blockquote: (b) => quote(b),
  quote: (b) => quote(b),
  pullquote: (b) => quote(b, ''),
  ...Object.fromEntries(LIST_TYPES.map((t) => [t, (b, c) => list(b, c, b.ordered === true || t === 'ordered-list' || t === 'numbered_list')])),
  callout,
  code: (b) => code(codeSource(b)),
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')))]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff))]),
  terminal: (b, c) => join([bold(b.title), ...kids(fieldOf(b, 'children'), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), ...kids(fieldOf(b, 'blocks'), c)]),
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), ...kids(t.blocks, c)]))),
  image: (b) => image(b),
  figure,
  table: (b) => table(b),
  footnote: (b) => join(asList(b.notes).map((note, i) => esc(`[${i + 1}] ${(isMap(note) && oneLine(note.text)) || '—'}`))),
  divider: () => '----',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return (Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c).replace(/^\n+/, '').trimEnd();
  } catch {
    return '';
  }
}

/**
 * The document as PmWiki page text: (:title:) from its title, a blank line, the blocks. `body: true`
 * writes the blocks alone, with no title, for a writer that reads only the doc's words, each once.
 */
export function toPmWiki(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const c = { depth: 0 };
  const out = join(all.map((b) => block(b, c)));
  const meta = isMap(doc) && !Array.isArray(doc) && isMap(doc.meta) ? doc.meta : {};
  const title = bare || !isMap(doc) || Array.isArray(doc) ? '' : oneLine(doc.title) || (typeof meta.title === 'string' ? oneLine(meta.title) : '');
  const text = join([title && `(:title ${escEnd(title.replace(MARKUP, keep), '(')}:)`, out]);
  return text === '' ? '' : `${text}\n`;
}

export const writer = {
  order: 239,
  format: {
    // Not a playground tab yet. An image is a name or an address the wiki reads; nothing is read here.
    name: 'pmwiki', writer: '@portable-doc/text toPmWiki', about: 'PmWiki page text, with a (:title:) line, to paste into a PmWiki site', key: 'pmwiki', ending: 'pmwiki', mcp: true, options: [], flags: [],
    write: (doc) => toPmWiki(doc),
  },
  registry: [
    // PmWiki: the body without (:title:), whose words repeat the title, as Muse's row writes its body.
    { order: 219, name: 'PmWiki', package: '@portable-doc/text', export: 'toPmWiki', writes: 'pmwiki', write: (blocks) => ({ output: toPmWiki(blocks, { body: true }) }) },
  ],
};

// Where no writers-keep test has a PmWiki reader yet, it is unread and packages/text/pmwiki-writer.test.mjs pins the form.
const PINNED = (what) => `no PmWiki reader here yet: packages/text/pmwiki-writer.test.mjs pins its ${what}`;
const SETTING = 'a setting; the schema types it as a plain string, so the test cannot tell its kind';

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...) and how the format shows what a test checks. A test-side declaration, kept out of
// the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  PmWiki: {
    anchors: { noAnchors: 'the PmWiki writer writes no [[#anchor]]: a #link is its words alone' },
    'block-ids': { noAnchors: 'the PmWiki writer writes no [[#anchor]] for a block, so no link can reach it' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code ([@ … @] blocks, a @] in the source spaced, no language)') },
    'code-tabs': { unread: PINNED("code, where each code tab is its label in '''bold''' over its [@ … @] block") },
    diagrams: { unread: PINNED('code, where a diagram is written as its source in [@ … @] or as its plain text') },
    embeds: { unread: PINNED('links ([[address | words]] for a safe address, the words only for another)') },
    equations: { unread: PINNED('math: an inline equation as @@code@@, a displayed one as its TeX in [@ … @]') },
    escape: { unread: PINNED('escapes (each run of PmWiki markup in doc text inside [= =])') },
    expandables: { marks: { mark: /^'''(.+)'''$/m } },
    footnotes: { unread: PINNED('footnotes (each [n] marker as written, every note as [n] and its text where the footnote block is)') },
    images: { unread: PINNED("images (Attach:name or the address, the alt in a ''caption'' line under it)") },
    'item-blocks': { unread: PINNED('lists, where a block under an item continues it on a \\\\ line') },
    'link-words': { unread: PINNED("links: a link's words are its [[address | words]] second part") },
    lists: { unread: PINNED('lists (* and # nested by repeat, ☐ and ☒ boxes, :term:definition for bold terms; no start number)') },
    marks: { unread: PINNED("marks ('''bold''' ''italic'' @@code@@ {+underline+} {-strike-} '^sup^' '_sub_')") },
    meta: { unread: PINNED('title as (:title:); author, date and lang have no place in a page, and the registry writes the body alone') },
    parse: { parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the page; the keep tests read its words back' } },
    quotes: { unread: PINNED('quotes (-> lines, the source on a — line last)') },
    spans: { unread: 'a PmWiki simple table has no merged cells: a table with spans is written in the plain-text form, as a paragraph' },
    stats: { unread: PINNED('blocks it has no form for, dropped as markup and written as their plain text in paragraphs') },
    steps: {
      excused: [
        ['form', "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own # list: the numbers show, but the format's reader gets no list"],
      ],
      form: /^#+ /m,
    },
    terminal: { unread: PINNED("terminal blocks (the title in '''bold''', each code block in [@ … @])") },
    title: { unread: PINNED('title ((:title:)); the registry writes the body alone') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, not written: PmWiki's [@ @] code has no language; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', SETTING],
        ['mode', SETTING],
        ['role', SETTING],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
