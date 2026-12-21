// SPDX-License-Identifier: Apache-2.0
// toZim: a PortableDoc document as a Zim desktop wiki page, the .txt a notebook holds, header and all.
//   Content-Type: text/x-zim-wiki         the header, Wiki-Format: zim 0.6, Creation-Date from meta.date only
//   ====== h1 ====== to == h5 ==          headings, six = for level 1; their words as Zim shows them
//   **b** //i// __h__ ~~s~~ ''mono''      strong, em, highlight (and underline), strike, code; ^{sup} _{sub}
//   [[https://x|words]]  [[guide:setup]]  a safe link; a doc link (./guide/setup.json) as its page, parts by :
//   {{./img.png?width=200}}               an image and its width
//   * item, 1. item, [ ] and [*]          lists and checklists, a tab a level
//   ''' … '''                             code; {{{code: lang="x" … }}} for one with a language
//   |head|  |---|  |cell|                 tables in Zim's pipe form
// A callout is its tone's label in bold, then its content and body; the footnotes are a numbered list at the end.
// Doc text Zim reads as markup (** // __ ~~ [[ {{ ^{ _{, @ at a word start, a line opening = * 1. a. [ ] or
// {{{) is wrapped in ''verbatim''; a '' in it is parted by a zero-width space, as verbatim cannot hold one,
// and so is a mark two runs would make. Every address passes safeUrl; a doc link is a page beside this one,
// never above it. Nothing is fetched or read; the same doc writes the same bytes.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from './inline.js';
import { LIST_TYPES, body, codeSource } from './blocks-prose.js';
import { calloutLabel } from './callout-tone.js';
import { fieldOf, itemOf } from './read-aliases.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, safeImageUrl, safeUrl, str } from './util.js';
import { cellContent, heldText, itemContent, listChildren, tableParts } from './confluence.js';

// The footnote blocks' notes, written at the end, and whether text is in a table cell: set for one call.
let endNotes = [];
let inCell = false;

const ZWSP = '​';
const RISK = /(?:\*{2,}|\/{2,}|_{2,}|~{2,}|\[{2,}|\{{2,}|[\^_]\{|(?<!\S)@(?=[\p{L}\p{N}_-]))+/gu;
// Two runs side by side that would make a mark of their ends: a zero-width space goes between.
const JOINS = new Set(['**', '//', '__', '~~', "''", '[[', '{{', '^{', '_{']);
// The last char written is kept by hand: out.at(-1) flattened the growing string each part, so many
// parts took time squared.
function glue(parts) {
  const out = [];
  let last = '';
  for (const p of parts) {
    if (p === '') continue;
    if (last !== '' && JOINS.has(last + p[0])) out.push(ZWSP);
    out.push(p);
    last = p.at(-1);
  }
  return out.join('');
}
// The marks the words being written sit in, as their closers' first chars: ** // ~~ __ as * / ~ _. Zim closes a
// mark at the first closer after it, one in ''verbatim'' too, so a verbatim run inside a mark parts each pair of
// its closer's char with a zero-width space: bold a**b is **a''*(ZWSP)*''b**, not **a''**''b**, which reads as bold a''.
let within = '';
// The // of a web address (https://x) is left whole: it ends no //italic//, as fromZim and Zim read it.
const PAIRED = /([*/~_])(?=\1)/g;
const SCHEME_END = /(?:https?|ftp):$/;
const ADDRESS_CHAR = /[^\s[\]{}|<>"']/;
const inAddress = (s, i) => SCHEME_END.test(s.slice(Math.max(0, i - 6), i)) && ADDRESS_CHAR.test(s[i + 2] ?? '\n');
const part = (s) => (within === '' ? s : s.replace(PAIRED, (c, _, i) => (within.includes(c) && !(c === '/' && inAddress(s, i)) ? c + ZWSP : c)));
const CLOSER = { strong: '*', em: '/', s: '~', u: '_' };
// write() run with the marks of `ws` around it.
function inMarks(ws, write) {
  const was = within;
  for (const w of ws) if (CLOSER[w] && !within.includes(CLOSER[w])) within += CLOSER[w];
  try {
    return write();
  } finally {
    within = was;
  }
}
const escRun = (s) => {
  const out = s.replace(/'(?=')/g, `'${ZWSP}`).replace(RISK, (m) => `''${part(m)}''`);
  return inCell ? out.replace(/\|/g, '\\|') : out;
};
// A web address in text stays as written, so Zim links it, unless it holds marks of its own.
const URL_RUN = /(?:https?|ftp):\/\/[^\s[\]{}|<>"']+/g;
const plainUrl = (u) => !/\/\/.*\/\/|\*\*|__|~~|''/.test(u);
/** Text as Zim shows it as written. */
function esc(s) {
  const t = str(s);
  const parts = [];
  let at = 0;
  for (const m of t.matchAll(URL_RUN)) {
    if (!plainUrl(m[0])) continue;
    parts.push(escRun(t.slice(at, m.index)), m[0]);
    at = m.index + m[0].length;
  }
  parts.push(escRun(t.slice(at)));
  return glue(parts);
}
const tidy = (s) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const join = (parts, sep = '\n\n') => parts.filter((p) => p !== '').join(sep);
// A line Zim would open a block with: a heading, a list item, a box, a code object.
const LINE_START = /^(?:=+|(?:\*|\d+\.|[a-zA-Z]\.|\[[ *x>]\])(?=[ \t])|\{\{\{)/;
// Inline content as one paragraph: its lines trimmed (a tab would indent), a blank one dropped.
const para = (s) => s.split('\n').map((l) => l.trim().replace(LINE_START, (m) => `''${m}''`)).filter(Boolean).join('\n');
const lines = (s) => join(s.split(/\n[ \t]*\n\s*/).map(para));
// A mark around words: its marks hug them, the spaces around stay outside.
function effect(open, s, close = open) {
  const core = s.trim();
  if (core === '') return s;
  const lead = s.length - s.trimStart().length;
  return glue([s.slice(0, lead), open, core, close, s.slice(lead + core.length)]);
}
const bold = (s) => (nonblank(s) ? effect('**', esc(oneLine(str(s)))) : '');

/* ── inline ── */

// Words Zim shows as written inside [[ ]]: one line, no ]] of their own.
const shown = (s) => oneLine(str(s)).replace(/\](?=\])/g, `]${ZWSP}`);
const urlEsc = (u) => u.replace(/[\s"<>[\]{}|]/g, (c) => encodeURIComponent(c));
const PART = /^(?![+.\s])[^\x00-\x1f\x7f:|[\]{}#?\\/]+(?<!\s)$/;
/** A doc link (./guide/setup.json#part) as its Zim page, guide:setup#part; a file beside this one as ./path; null for another. */
function pageOf(href) {
  if (/^[a-z][a-z0-9+.-]*:|^[/\\~]|[\x00-\x1f\x7f]|(?:^|[/\\])\.\.(?:[/\\]|$)/i.test(href)) return null;
  const m = /^(?:\.\/)?((?:[^/?#]+\/)*[^/?#]+)\.json(?:#([\w.-]+))?$/i.exec(href);
  if (m) {
    const parts = m[1].split('/');
    return parts.every((p) => PART.test(p) && p !== '.') ? `${parts.join(':')}${m[2] ? `#${m[2]}` : ''}` : null;
  }
  if (/^#[\w.-]+$/.test(href)) return href;
  const file = href.replace(/^\.\//, '');
  return /^[^\s|[\]{}?#]+$/.test(file) && !file.startsWith('.') ? `./${file}` : null;
}
/** Where a link goes in Zim: a web or mail address as written, a doc link as its page, a file beside this one; null for another. */
function linkTarget(href) {
  const raw = str(href).trim();
  const url = safeUrl(raw);
  if (url !== null && /^(?:https?|ftp|mailto):/i.test(url)) return urlEsc(url);
  const page = pageOf(url ?? raw);
  return page !== null && (url !== null || !page.startsWith('./')) ? page : null;
}
/** [[target|words]], or [[target]] where the words are the target; the words alone where it has none. */
function link(href, words) {
  const target = linkTarget(href);
  const w = shown(words);
  if (target === null) return esc(words);
  return w === '' || w === target ? `[[${target}]]` : `[[${target}|${w}]]`;
}

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const unwrap = (nodes) => nodes.flatMap((n) => (isMap(n) && Array.isArray(n.content) && n.content.length ? n.content : [n]));
const MARKS = { strong: ['**'], em: ['//'], s: ['~~'], u: ['__'], sup: ['^{', '}'], sub: ['_{', '}'] };
const wrapMark = (w, s) => effect(MARKS[w][0], s, MARKS[w][1]);
// Code on one line, its words as written: ''code''; one holding '' is escaped text, as verbatim cannot hold it.
// A space at its edge stays inside, as fromZim keeps it: code ' ab' between x and y is x'' ab''y, not x''ab''y,
// which reads back as xaby.
function mono(v) {
  const s = str(v).replace(/\s+/g, ' ');
  if (s.trim() === '') return v === '' ? '' : ' ';
  return s.includes("''") || s.startsWith("'") || s.endsWith("'") ? esc(s) : `''${part(s)}''`;
}

function leaf(n, linked) {
  let text = leafValue(n);
  let code = false;
  const wraps = [];
  let href;
  const raw = asList(n.marks);
  const firstLink = raw.findIndex((m) => markName(m) === 'link');
  // Last to first, as the plain-text writer reads them: the first mark that replaces the text wins.
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    switch (markName(m)) {
      case 'bold': case 'strong': wraps.push('strong'); break;
      case 'italic': case 'em': wraps.push('em'); break;
      case 'strike': case 's': case 'strikethrough': wraps.push('s'); break;
      case 'underline': case 'highlight': case 'mark': wraps.push('u'); break;
      case 'sup': case 'superscript': wraps.push('sup'); break;
      case 'sub': case 'subscript': wraps.push('sub'); break;
      case 'code': code = true; break;
      case 'link': if (i === firstLink && !linked) href = markAttr(m, 'href'); break;
      case 'wikilink': text = markAttr(m, 'alias') || text; break;
      case 'blockref': text = `^${markAttr(m, 'anchor')}`; break;
      case 'tag': text = `#${markAttr(m, 'name')}`; break;
      case 'valueref': text = markAttr(m, 'fallback'); break;
      default: break;
    }
  }
  const write = (words, ws) => {
    let out = inMarks(ws, () => (href !== undefined ? link(href, words) : code ? mono(words) : esc(words)));
    for (const w of ws) out = wrapMark(w, out);
    return out;
  };
  // Zim closes ^{sup} and _{sub} at the first } and has no escape for one, so words holding a } are written in
  // pieces: each run between the }s with the marks up to the outermost sup or sub, each } with those marks but
  // sup and sub; a mark outside them wraps the pieces once. Sup a}b is ^{a}}^{b}, read back as sup a, }, sup b,
  // never as sup a then the words }b} after it. The split is of the words, before they are escaped or wrapped:
  // each piece is escaped as words of its own (an @ a piece opens is no tag), and a bold, code or link inside the
  // sup is whole in each piece. One split, so linear time.
  const last = Math.max(wraps.lastIndexOf('sup'), wraps.lastIndexOf('sub'));
  if (last === -1 || !text.includes('}')) return write(text, wraps);
  const inner = wraps.slice(0, last + 1);
  const outer = wraps.slice(last + 1);
  const shut = inner.filter((w) => w !== 'sup' && w !== 'sub');
  let out = inMarks(outer, () => {
    const pieces = [];
    text.split('}').forEach((words, i) => {
      if (i > 0) pieces.push(write('}', shut));
      if (words !== '') pieces.push(write(words, inner));
    });
    return glue(pieces);
  });
  for (const w of outer) out = wrapMark(w, out);
  return out;
}

// A web address a run's words end in reads on through a mark's ** // ~~ __ ^{ or _{ right after it, as
// Zim and fromZim take every address character, so https://a.b then italic x would read back as the one
// link https://a.b//x//. Such an address goes in [[ ]], which ends it: [[https://a.b]]//x//. Each part is
// walked back once, from its end to the address's scheme, so a long run of words writes in linear time.
const OPENS = /^(?:\*\*|\/\/|~~|__|[\^_]\{)/;
const WRAPS = new Set(['bold', 'strong', 'italic', 'em', 'strike', 's', 'strikethrough', 'underline', 'highlight', 'mark', 'sup', 'superscript', 'sub', 'subscript', 'code']);
// A text leaf written as its escaped words alone, with no mark, code or link of its own around them.
const plainLeaf = (n, linked) => isMap(n) && str(n.type) === 'text' && asList(n.marks).every((m) => !WRAPS.has(markName(m)) && (linked || markName(m) !== 'link'));
function bareBeforeMark(parts, nodes, linked) {
  for (let i = 1; i < parts.length; i++) {
    if (!OPENS.test(parts[i])) continue;
    // Back over the plain leaves before this part, char by char: a char no address holds, or a
    // ** ~~ __ or // of no scheme's, means the words end in no bare address.
    let next = '';
    let found = null;
    for (let j = i - 1; j >= 0 && found === null && plainLeaf(nodes[j], linked); j--) {
      const s = parts[j];
      // glue() puts a zero-width space between two parts that would make a pair (https:/ then /a.b),
      // and no address holds one: the words there end in no bare address.
      if (next !== '' && s !== '' && JOINS.has(s.at(-1) + next)) break;
      let k = s.length - 1;
      for (; k >= 0; k--) {
        const c = s[k];
        if (!ADDRESS_CHAR.test(c)) break;
        if (c === next && (c === '*' || c === '~' || c === '_')) break;
        if (c === '/' && next === '/') {
          const scheme = /(?:https?|ftp):$/.exec(s.slice(Math.max(0, k - 6), k));
          if (scheme) found = [j, k - scheme[0].length];
          break;
        }
        next = c;
      }
      if (k >= 0) break;
    }
    if (found === null) continue;
    const [j, at] = found;
    // A [ of the words just before is parted from the [[, as glue() parts one across runs: [[[ would open the link early.
    const before = parts[j].slice(0, at);
    parts[j] = `${before}${before.endsWith('[') ? ZWSP : ''}[[${parts[j].slice(at)}`;
    parts[i - 1] += ']]';
  }
  return parts;
}

/** Inline content as Zim, counting levels as the plain-text writer does, to MAX_VALUE_DEPTH. */
function inline(nodes, depth = 0, linked = false) {
  if (depth >= MAX_VALUE_DEPTH) return esc(TOO_DEEP);
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(str(nodes));
  if (Array.isArray(nodes)) {
    const ns = unwrap(nodes);
    return glue(bareBeforeMark(ns.map((n) => inline(n, depth + 1, linked)), ns, linked));
  }
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = () => inline(asList(n.children), depth + 1, linked);
  switch (str(n.type)) {
    case 'text': return leaf(n, linked);
    case 'strong': case 'bold': return wrapMark('strong', inMarks(['strong'], kids));
    case 'em': case 'italic': return wrapMark('em', inMarks(['em'], kids));
    case 'strike': case 's': case 'strikethrough': return wrapMark('s', inMarks(['s'], kids));
    case 'underline': case 'highlight': return wrapMark('u', inMarks(['u'], kids));
    case 'code': return mono(codeValue(n));
    case 'link': return linked ? kids() : link(n.href, inlineText(asList(n.children)));
    case 'wikilink': return esc((str(n.alias) || inlineText(n.children) || str(n.target)).trim());
    case 'blockref': return esc(`^${str(n.anchor)}`);
    case 'tag': return esc(`#${str(n.name)}`);
    case 'chip': return esc([str(n.text), str(n.note)].filter(Boolean).join(' — '));
    case 'valueref': return esc(typeof n.resolved === 'string' && n.resolved !== '' ? n.resolved : str(n.fallback));
    default: {
      // A node of a type no writer knows: every word it holds, read as the plain-text writer reads it.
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
// ====== words ======: six = for level 1 down to two for levels 5 and 6.
function headingLine(words, level) {
  const t = esc(oneLine(words));
  const eq = '='.repeat(Math.max(2, 7 - level));
  return t === '' ? '' : `${eq} ${t} ${eq}`;
}
const heading = (b) => headingLine(inlineText(body(b)), levelOf(b));

// One line an item, a tab a level: * or a number, a checklist's [ ] or [*]. An item's other blocks
// continue its line when they are one plain line, else follow the list on their own.
const ITEM = /^\t*(?:\*|\d+\.|\[[ *]\]) /;
function list(b, c, ordered = b.ordered === true) {
  const pad = '\t'.repeat(c.level);
  const start = Number.isSafeInteger(b.start) && b.start >= 0 ? b.start : 1;
  const out = [];
  asList(b.items).forEach((it, i) => {
    const mark = b.task === true ? (isMap(it) && it.checked === true ? '[*]' : '[ ]') : ordered ? `${start + i}.` : '*';
    let line = `${pad}${mark} ${oneLine(inline(itemContent(it)))}`;
    for (const k of listChildren(it)) {
      const nested = LIST_TYPES.includes(k.type);
      const s = block(k, { ...c, depth: c.depth + 1, level: nested ? c.level + 1 : 0 });
      if (s === '') continue;
      if (nested && ITEM.test(s)) {
        out.push(line);
        line = s;
      } else if (!/\n|^(?:[|\t=]|'''|\{\{\{)/.test(s)) line += ` ${s}`;
      else {
        out.push(line, `\n${s}\n`);
        line = '';
      }
    }
    if (line !== '') out.push(line);
  });
  return tidy(out.join('\n').replace(/\n{3,}/g, '\n\n'));
}

// Zim has no callout: its tone's label (and title) in bold, then its content and body.
const callout = (b, c) => join([bold(calloutLabel(b)), para(inline(body(b))), blocks(isMap(b.slots) ? asList(b.slots.body) : [], c)]);

// ''' … ''' (or {{{code: lang="x" … }}} for a language), the source as written; the other form when it
// holds this one's closing line, so it cannot close early; its escaped lines when it holds both.
// Its line ends at the close dropped, walked back by hand: /\n+$/ tried each newline of a run as a start,
// so a long run inside the code took time squared.
function code(source, lang) {
  const raw = str(source);
  let end = raw.length;
  while (end > 0 && raw.charCodeAt(end - 1) === 10) end--;
  const src = raw.slice(0, end).replace(/^\n+/, '');
  if (src.trim() === '') return '';
  const l = str(lang).trim().toLowerCase();
  const holds = (close) => src.split('\n').some((x) => x.trim() === close);
  if (/^[a-z0-9][\w+#.-]{0,39}$/.test(l) && !holds('}}}')) return `{{{code: lang="${l}"\n${src}\n}}}`;
  if (!holds("'''")) return `'''\n${src}\n'''`;
  return holds('}}}') ? lines(esc(src)) : `{{{code:\n${src}\n}}}`;
}

// Zim has no math: a displayed equation is its TeX as code, an inline one as ''code''.
function equation(b) {
  const tex = str(b.tex).trim();
  if (tex === '') return '';
  return b.display === true ? code(tex, '') : mono(tex);
}

// A quote is a tab-indented run, the source after a — on the last line.
function quote(b, cite = nonblank(fieldOf(b, 'cite'))) {
  const t = para(inline(body(b)));
  return join([t, cite && `— ${esc(oneLine(cite))}`], '\n').split('\n').filter(Boolean).map((l) => `\t${l}`).join('\n');
}

// {{./src?width=N}}, with a caption in italics under it. An unsafe address is its words only.
function image(b, caption = '') {
  const src = str(b.src).trim();
  const url = src === '' ? null : safeImageUrl(src);
  const cap = oneLine(str(caption));
  const at = url === null ? null : /^[a-z][a-z0-9+.-]*:/i.test(url) ? urlEsc(url) : pageOf(url);
  if (at === null || at.startsWith('#')) return lines(esc([oneLine(str(b.alt)), cap].filter(Boolean).join('\n\n')));
  const width = Number.isSafeInteger(b.width) && b.width > 0 && !at.includes('?') ? `?width=${b.width}` : '';
  return join([`{{${at}${width}}}`, cap && effect('//', esc(cap))]);
}

function figure(b, c) {
  if (isMap(b.child) && b.child.type === 'image') return image(b.child, str(b.caption));
  const caption = esc(oneLine(str(b.caption)));
  return join([isMap(b.child) ? blocks([b.child], c) : '', caption && effect('//', caption)]);
}

// |head|head| over |---|---|, then |cell|cell|, one row a line; a | in a cell's text is \|.
function cell(x) {
  inCell = true;
  try {
    return oneLine(inline(cellContent(x))) || ' ';
  } finally {
    inCell = false;
  }
}
function table(b) {
  const parts = tableParts(b);
  if (parts === null) return fallback(b);
  const { head, cells, n } = parts;
  if (n === 0) return '';
  const row = (r) => `|${Array.from({ length: n }, (_, j) => `${cell(r[j] ?? '')}|`).join('')}`;
  return [row(head), `|${'---|'.repeat(n)}`, ...cells.map(row)].join('\n');
}

// A footnote block's notes go to the end of the page, a numbered list.
function footnote(b) {
  const notes = asList(b.notes).map((note) => (isMap(note) ? oneLine(str(note.text)) : ''));
  const list = notes.map((t, i) => (t ? `${i + 1}. ${esc(t)}` : '')).filter(Boolean).join('\n');
  if (list) endNotes.push(list);
  return '';
}

// Another block: its plain text as paragraphs, each equation in it kept as its TeX in ''code''.
const fallback = (b) => heldText(b, (t) => lines(esc(t)), mono);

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
  code: (b) => code(codeSource(b), fieldOf(b, 'lang')),
  // Each code tab its label in bold over its code; a diff its file and language over its own.
  'code-tabs': (b) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), code(str(itemOf(t, 'code-tabs.tabs[]', 'value')), t.language || t.lang)]))),
  diff: (b) => join([lines(esc([str(b.file).trim(), str(b.lang).trim()].filter(Boolean).join(' · '))), code(str(b.diff), 'diff')]),
  terminal: (b, c) => join([bold(b.title), blocks(asList(fieldOf(b, 'children')), c), lines(esc(str(b.footer)))]),
  equation,
  expandable: (b, c) => join([bold(b.summary), blocks(asList(fieldOf(b, 'blocks')), c)]),
  // Each tab its label in bold over its blocks, so a heading in a tab stays a heading.
  tabs: (b, c) => join(asList(b.tabs).filter(isMap).map((t) => join([bold(t.label), blocks(asList(t.blocks), c)]))),
  image: (b) => image(b),
  figure,
  table,
  footnote,
  divider: () => '',
};

function block(b, c) {
  if (!isMap(b)) return '';
  if (c.depth >= MAX_DEPTH) return esc(TOO_DEEP);
  const type = str(b.type);
  try {
    return tidy((Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : fallback)(b, c));
  } catch {
    return '';
  }
}

/** Blocks one level below the context's, out of any list. */
const blocks = (list, c) => join(asList(list).map((b) => block(b, { ...c, depth: c.depth + 1, level: 0 })));

/**
 * The document as a Zim wiki page: the header (Content-Type, Wiki-Format and, from meta.date only,
 * Creation-Date), then the title as its level 1 heading (unless the first block is a heading saying
 * it), the blocks, and the footnotes as a numbered list at the end. `body: true` leaves the header out,
 * as LaTeX's body does: the page's text alone, for a writer that reads only the doc's words.
 */
export function toZim(doc, { body: bare = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const named = isMap(doc) && !Array.isArray(doc) ? oneLine(nonblank(doc.title)) : '';
  const date = isMap(doc) && isMap(doc.meta) && typeof doc.meta.date === 'string' ? oneLine(doc.meta.date.replace(/[\x00-\x1f\x7f]/g, ' ')) : '';
  const first = all.find(isMap);
  const said = isHeading(first) && oneLine(inlineText(body(first))) === named;
  endNotes = [];
  inCell = false;
  try {
    const out = all.map((b) => block(b, { depth: 0, level: 0 }));
    const text = join([named && !said ? headingLine(named, 1) : '', ...out, ...endNotes]);
    const head = ['Content-Type: text/x-zim-wiki', 'Wiki-Format: zim 0.6', ...(date ? [`Creation-Date: ${date}`] : [])].join('\n');
    const page = text === '' ? '' : `${text}\n`;
    return bare ? page : `${head}\n\n${page}`;
  } finally {
    endNotes = [];
    inCell = false;
  }
}
