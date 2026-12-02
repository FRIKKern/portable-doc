// SPDX-License-Identifier: Apache-2.0
// An AsciiDoc file (an Antora page, a book chapter) as a PortableDoc doc, with no AsciiDoc processor:
// its common subset, read line by line. `= Title` is the doc's title, the header's author line and
// every :attr: entry its meta, and {attr} is replaced. == to ====== are headings; * and . lists nest
// by marker; [source,lang] ---- and .... blocks are code; |=== is a table; NOTE: and [NOTE] ==== are
// callouts; image:: is an image; [[id]] and [#id] give the next block its id. Anything else keeps its
// words as a paragraph, with one ASCIIDOC_KEPT_AS_TEXT notice for the first of each kind.

import { toneOf } from './admonition-import.js';
import { merge, text } from './from-markdown-inline.js';
import { MAX_DEPTH, safeUrl, str } from './util.js';

/** The code of the notice that a kind of AsciiDoc the import does not read kept its words as a paragraph. */
export const ASCIIDOC_KEPT_AS_TEXT = 'asciidoc_kept_as_text';

const ADMONITIONS = new Set(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION']);
// Block styles read here, or that change nothing a doc keeps (a list's numbering style).
const READ_STYLES = new Set(['', 'source', 'listing', 'literal', 'normal', 'discrete', 'arabic', 'loweralpha', 'upperalpha', 'lowerroman', 'upperroman', ...ADMONITIONS]);
const BUILT_IN = { empty: '', sp: ' ', nbsp: '\u00a0', zwsp: '\u200b', apos: "'", quot: '"', amp: '&', lt: '<', gt: '>', plus: '+', vbar: '|', startsb: '[', endsb: ']' };
// How many list markers there are (* to *****, . to ..... and -), so a list nests at most this many lists.
const LIST_MARKERS = 11;
// A block inside a delimited block or after a list's `+` line is one level more of that: each adds
// at most a container and LIST_MARKERS lists, so past this the doc could go past validate's MAX_DEPTH.
// There a delimited block keeps its lines as one paragraph and a `+` line ends its list.
const atLimit = (ctx) => (ctx.depth + 2) * (LIST_MARKERS + 1) > MAX_DEPTH;

const BLANK = /^[ \t]*$/;
const COMMENT = /^\/\/(?!\/\/)/;
const DOC_TITLE = /^=[ \t]+(\S.*?)[ \t]*$/;
const HEADING = /^(={1,6})[ \t]+(\S.*?)(?:[ \t]+=+)?[ \t]*$/;
const ATTR_ENTRY = /^:(!?)(\w[\w-]*)(!?):(?:[ \t]+(.*?))?[ \t]*$/;
const ANCHOR = /^\[\[([A-Za-z_][\w:.-]*)(?:,[^\]]*)?\]\][ \t]*$/;
const ATTR_LINE = /^\[(?!\[)(.*)\][ \t]*$/;
const BLOCK_TITLE = /^\.(?![.\s])(.*\S)[ \t]*$/;
const DELIM = /^(-{4,}|\.{4,}|={4,}|\*{4,}|_{4,}|\+{4,}|\/{4,}|--)[ \t]*$/;
const TABLE = /^(\|={3,})[ \t]*$/;
const BREAK = /^(?:'{3,}|-{3}|\*{3})[ \t]*$/;
const PAGE_BREAK = /^<<<[ \t]*$/;
const LIST_ITEM = /^[ \t]*(\*{1,5}|-|\.{1,5}|\d{1,9}\.)[ \t]+(\S.*)$/;
const CONTINUE = /^\+[ \t]*$/;
const ADMONITION = /^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):[ \t]+(\S.*)$/;
const MACRO = /^([A-Za-z][\w-]*)::(\S*?)\[(.*)\][ \t]*$/;
// A cell's spec written before its `|` at a line's start (`a|`, `2+|`, `^.>|`).
const CELL_SPEC = /^[ \t]*(?:\d+(?:\.\d+)?[+*])?[<^>]?(?:\.[<^>])?[adehlmsv]?[ \t]*$/;

// Inline: sticky patterns tried where their first character stands.
const WORD = /[\p{L}\p{N}_]/u;
const CODE2 = /``(.+?)``/y;
const CODE1 = /`([^`\n]+)`(?![\p{L}\p{N}_])/uy;
const STRONG2 = /\*\*([^*\n]+?)\*\*/y;
const STRONG1 = /\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\p{L}\p{N}_])/uy;
const EM2 = /__([^_\n]+?)__/y;
const EM1 = /_(?!\s)([^_\n]+?)(?<!\s)_(?![\p{L}\p{N}_])/uy;
const XREF = /<<([^<>,\n]+?)(?:,[ \t]*([^<>\n]+?))?>>/y;
const XREF_MACRO = /xref:([^\s[\]]+)\[([^\]\n]*)\]/y;
const LINK_MACRO = /link:([^\s[\]]+)\[([^\]\n]*)\]/y;
const WEB = /(https?:\/\/[^\s[\]<>"]+)(?:\[([^\]\n]*)\])?/y;
const ESCAPES = new Set(['*', '_', '`', '<', '#', '+', '[']);

/** `s` with each {name} an attribute holds replaced by its value; `\{name}` stays as written, unescaped. */
const sub = (ctx, s) => s.replace(/\\?\{(\w[\w-]*)\}/g, (all, name) => (all[0] === '\\' ? all.slice(1) : ctx.attrs.get(name.toLowerCase()) ?? all));

function setAttr(ctx, m) {
  const name = m[2].toLowerCase();
  if (m[1] || m[3]) {
    ctx.attrs.delete(name);
    ctx.meta.delete(name);
    return;
  }
  const value = sub(ctx, m[4] ?? '');
  ctx.attrs.set(name, value);
  ctx.meta.set(name, value);
}

/** An attribute list's words, `a,b,key="c,d"`, as { pos, named }. */
function attrList(s) {
  const pos = [];
  const named = {};
  for (const m of s.matchAll(/(?:^|,)[ \t]*(?:([\w-]+)[ \t]*=[ \t]*)?(?:"([^"]*)"|'([^']*)'|([^,]*))/g)) {
    const value = m[2] ?? m[3] ?? m[4].trim();
    if (m[1]) named[m[1]] = value;
    else pos.push(value);
  }
  return { pos, named };
}

const fresh = () => ({ id: '', style: '', second: '', title: '', named: {}, opts: new Set() });

// A block attribute line, `[source,java]`, `[#id.role%header]` or `[cols="1,2",options="header"]`, onto `pend`.
function readAttrs(pend, body) {
  const { pos, named } = attrList(body);
  const first = pos[0] ?? '';
  const style = first.split(/[#.%]/)[0].trim();
  if (style) pend.style = style;
  if (pos[1] !== undefined) pend.second = pos[1];
  const id = /#([^#.%\s]+)/.exec(first)?.[1] ?? named.id;
  if (id) pend.id = id;
  for (const m of first.matchAll(/%([^#.%\s]+)/g)) pend.opts.add(m[1]);
  for (const o of (named.options ?? named.opts ?? '').split(/[ ,]+/)) if (o) pend.opts.add(o);
  Object.assign(pend.named, named);
}

// The first block of each kind the import does not read, for its notice.
function keep(ctx, kind, line, block) {
  if (!ctx.seen.has(kind)) ctx.seen.set(kind, { line, block });
}

const push = (out, list) => {
  for (const x of list) out.push(x);
};

/** An address as a link or image holds it: a bare relative path gets `./`; one validate refuses is null. */
function hrefOf(target) {
  if (!target) return null;
  return safeUrl(/^[a-z][\w+.-]*:|^[/#?]|^\.\.?\//i.test(target) ? target : `./${target}`);
}

// ── inline ──────────────────────────────────────────────────────────────

function inline(ctx, raw) {
  return marks(sub(ctx, raw), 0, false);
}

function marks(s, depth, inLink) {
  if (depth > 8) return s ? [text(s)] : [];
  const out = [];
  let buf = '';
  for (let i = 0; i < s.length; ) {
    if (s[i] === '\\' && ESCAPES.has(s[i + 1])) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    const got = token(s, i, depth, inLink);
    if (!got) {
      buf += s[i++];
      continue;
    }
    if (buf) out.push(text(buf));
    buf = '';
    push(out, got[0]);
    i += got[1];
  }
  if (buf) out.push(text(buf));
  return merge(out);
}

// The inline node(s) that start at s[i] and their length, or null.
function token(s, i, depth, inLink) {
  const free = i === 0 || !WORD.test(s[i - 1]);
  const at = (re) => {
    re.lastIndex = i;
    return re.exec(s);
  };
  const mark = (type, m) => {
    const children = m && marks(m[1], depth + 1, inLink);
    return children?.length ? [[{ type, children }], m[0].length] : null;
  };
  const link = (href, words, fallback, length) => {
    const label = words.replace(/\^$/, '').trim();
    const children = label ? marks(label, depth + 1, true) : [];
    const shown = children.length ? children : [text(fallback)];
    return [href ? [{ type: 'link', href, children: shown }] : shown, length];
  };
  let m;
  switch (s[i]) {
    case '`':
      m = at(CODE2) ?? (free ? at(CODE1) : null);
      return m ? [[{ type: 'code', value: m[1] }], m[0].length] : null;
    case '*':
      return mark('strong', at(STRONG2) ?? (free ? at(STRONG1) : null));
    case '_':
      return mark('em', at(EM2) ?? (free ? at(EM1) : null));
    case '<':
      m = inLink ? null : at(XREF);
      return m && link(xrefOf(m[1].trim()), m[2] ?? '', m[1].trim(), m[0].length);
    case 'x':
      m = inLink || !free ? null : at(XREF_MACRO);
      return m && link(xrefOf(m[1]), m[2], m[1], m[0].length);
    case 'l':
      m = inLink || !free ? null : at(LINK_MACRO);
      return m && link(hrefOf(m[1]), m[2], m[1], m[0].length);
    case 'h': {
      m = inLink || !free ? null : at(WEB);
      if (!m) return null;
      if (m[2] !== undefined) return link(safeUrl(m[1]), m[2], m[1], m[0].length);
      const url = m[1].replace(/[.,;:!?)]+$/, '');
      return link(safeUrl(url), '', url, url.length);
    }
    default:
      return null;
  }
}

// A cross reference's address: an id in this doc, else a page (`other.adoc#part`) beside it.
const xrefOf = (target) => (/\.adoc\b|#/.test(target) ? hrefOf(target) : `#${target}`);

// ── blocks ──────────────────────────────────────────────────────────────

// Lines joined as AsciiDoc wraps them: a line ending ` +` breaks, any other joins with a space.
function joined(lines) {
  let s = '';
  lines.forEach((l, k) => {
    const hard = /[ \t]\+$/.test(l);
    s += (hard ? l.replace(/[ \t]+\+$/, '') : l).trim();
    if (k < lines.length - 1) s += hard ? '\n' : ' ';
  });
  return s;
}

// A paragraph's lines from `i`: up to a blank line or a delimiter (in a list's `+` block, a list
// item or another `+` too), comment lines left out.
function paraLines(lines, i, to, inList) {
  const out = [i < to ? lines[i] : ''];
  const ends = (l) => BLANK.test(l) || DELIM.test(l) || TABLE.test(l) || (inList && (LIST_ITEM.test(l) || CONTINUE.test(l)));
  for (i++; i < to && !ends(lines[i]); i++) if (!COMMENT.test(lines[i])) out.push(lines[i]);
  return [out, i];
}

const code = (value, lang) => (lang ? { type: 'code', value, lang } : { type: 'code', value });
const words = (line) => ({ type: 'paragraph', content: [text(line.trim())] });

// An admonition as a callout: its first paragraph its content, the rest its body.
function callout(word, blocks, title) {
  const body = [...blocks];
  const content = body[0]?.type === 'paragraph' && !body[0].id ? body.shift().content : [];
  return { type: 'callout', tone: toneOf(word), ...(title && { title }), content, ...(body.length && { slots: { body } }) };
}

/** Blocks from lines [from, to); with `one`, it stops after the first block. Returns { blocks, next }. */
function parse(ctx, from, to, one = false) {
  const { lines } = ctx;
  const out = [];
  let pend = fresh();
  let i = from;
  const emit = (blocks, line) => {
    const title = pend.title;
    const shown = title ? inline(ctx, title) : [];
    if (shown.length) out.push({ type: 'paragraph', content: [{ type: 'strong', children: shown }] });
    if (blocks[0] && pend.id && !blocks[0].id && !ctx.ids.has(pend.id)) {
      ctx.ids.add(pend.id);
      blocks[0].id = pend.id;
    }
    if (blocks[0] && !READ_STYLES.has(pend.style)) keep(ctx, pend.style, line, blocks[0]);
    push(out, blocks);
    pend = fresh();
  };
  while (i < to && !(one && out.length)) {
    const line = lines[i];
    const at = i;
    let m;
    if (BLANK.test(line) || COMMENT.test(line) || PAGE_BREAK.test(line)) i++;
    else if ((m = ATTR_ENTRY.exec(line))) {
      setAttr(ctx, m);
      i++;
    } else if ((m = ANCHOR.exec(line))) {
      pend.id = m[1];
      i++;
    } else if ((m = ATTR_LINE.exec(line))) {
      readAttrs(pend, m[1]);
      i++;
    } else if ((m = BLOCK_TITLE.exec(line))) {
      pend.title = m[1];
      i++;
    } else if ((m = HEADING.exec(line))) {
      emit([{ type: 'heading', level: m[1].length, content: inline(ctx, m[2]) }], at);
      i++;
    } else if ((m = TABLE.exec(line)) || (m = DELIM.exec(line))) {
      const end = close(lines, i, to, m[1]);
      i = Math.min(end + 1, to);
      emit(delimited(ctx, m[1], at + 1, end, pend), at);
    } else if (BREAK.test(line)) {
      emit([{ type: 'divider' }], at);
      i++;
    } else if ((m = MACRO.exec(line))) {
      const image = m[1].toLowerCase() === 'image' ? imageOf(ctx, m[2], m[3]) : null;
      const block = image ?? words(line);
      if (!image) keep(ctx, m[1].toLowerCase(), at, block);
      emit([block], at);
      i++;
    } else if (LIST_ITEM.test(line)) {
      const r = list(ctx, i, to, pend);
      emit([r.block], at);
      i = r.next;
    } else {
      const [ls, next] = paraLines(lines, i, to, ctx.inList > 0);
      i = next;
      const adm = ADMONITION.exec(ls[0]);
      if (adm) {
        ls[0] = adm[2];
        const title = pend.title;
        pend.title = '';
        emit([callout(adm[1], [{ type: 'paragraph', content: inline(ctx, joined(ls)) }], title)], at);
      } else if (/^[ \t]/.test(ls[0]) || ['source', 'listing', 'literal'].includes(pend.style)) {
        const indent = ls.reduce((n, l) => Math.min(n, /^[ \t]*/.exec(l)[0].length), Infinity);
        emit([code(ls.map((l) => l.slice(indent)).join('\n'), pend.style === 'source' ? pend.second : '')], at);
      } else if (ADMONITIONS.has(pend.style)) {
        const title = pend.title;
        pend.title = '';
        emit([callout(pend.style, [{ type: 'paragraph', content: inline(ctx, joined(ls)) }], title)], at);
      } else emit([{ type: 'paragraph', content: inline(ctx, joined(ls)) }], at);
    }
  }
  return { blocks: out, next: i };
}

// The line that closes the delimiter opened at line i, else `to` (an unclosed block runs to the end).
function close(lines, i, to, delim) {
  for (let j = i + 1; j < to; j++) if (lines[j].trimEnd() === delim) return j;
  return to;
}

// A delimited block's lines [a, b) as blocks, by its delimiter and the attributes before it.
function delimited(ctx, delim, a, b, pend) {
  const kind = delim[0];
  if (kind === '|') return tableOf(ctx, a, b, pend);
  if (kind === '/') return [];
  if ((kind === '-' && delim !== '--') || kind === '.') {
    const lang = kind === '-' && pend.style === 'source' ? pend.second || (ctx.attrs.get('source-language') ?? '') : '';
    return [code(ctx.lines.slice(a, b).join('\n'), lang)];
  }
  if (kind === '+' || atLimit(ctx)) {
    const block = words(ctx.lines.slice(a, b).join(' '));
    if (!block.content[0].value) return [];
    keep(ctx, kind === '+' ? 'passthrough' : 'nesting', a - 1, block);
    return [block];
  }
  const { inList } = ctx;
  ctx.depth++;
  ctx.inList = 0;
  const inner = parse(ctx, a, b).blocks;
  ctx.depth--;
  ctx.inList = inList;
  if (ADMONITIONS.has(pend.style) && (kind === '=' || delim === '--')) {
    const title = pend.title;
    pend.title = '';
    return [callout(pend.style, inner, title)];
  }
  const lost = { '=': 'example', '*': 'sidebar', _: 'quote' }[kind];
  if (lost && inner.length) keep(ctx, lost, a - 1, inner[0]);
  return inner;
}

// A list from line `from`: its items, their wrapped lines, blocks joined by a `+` line, and the
// items with another marker nested under the item before them.
function list(ctx, from, to, pend) {
  const { lines } = ctx;
  const entries = [];
  let i = from;
  while (i < to) {
    const line = lines[i];
    const m = LIST_ITEM.exec(line);
    const last = entries.at(-1);
    if (m) {
      entries.push({ marker: /^\d/.test(m[1]) ? '.' : m[1], words: [m[2]], blocks: [], open: true });
      i++;
    } else if (CONTINUE.test(line) && i + 1 < to && LIST_ITEM.test(lines[i + 1])) i++;
    else if (CONTINUE.test(line) && !atLimit(ctx)) {
      ctx.inList++;
      ctx.depth++;
      const r = parse(ctx, i + 1, to, true);
      ctx.inList--;
      ctx.depth--;
      push(last.blocks, r.blocks);
      last.open = false;
      i = r.next;
    } else if (BLANK.test(line)) {
      let j = i;
      while (j < to && BLANK.test(lines[j])) j++;
      if (j >= to || !LIST_ITEM.test(lines[j])) break;
      i = j;
    } else if (COMMENT.test(line)) i++;
    else if (last.open && !CONTINUE.test(line) && !DELIM.test(line) && !TABLE.test(line)) {
      last.words.push(line);
      i++;
    } else break;
  }
  const [block] = build(ctx, entries, 0, []);
  const start = pend.named.start;
  if (block.ordered && /^-?\d{1,9}$/.test(start ?? '')) block.start = Number(start);
  return { block, next: i };
}

function build(ctx, entries, k, chain) {
  const { marker } = entries[k];
  const items = [];
  while (k < entries.length && entries[k].marker === marker) {
    const entry = entries[k++];
    const children = [...entry.blocks];
    while (k < entries.length && entries[k].marker !== marker && !chain.includes(entries[k].marker)) {
      const [child, next] = build(ctx, entries, k, [...chain, marker]);
      children.push(child);
      k = next;
    }
    const content = inline(ctx, joined(entry.words));
    items.push(children.length ? { content, children } : content);
  }
  return [{ type: 'list', ordered: marker[0] === '.', items }, k];
}

// A |=== table: each `|` starts a cell, a line without one continues the cell before, and [cols]
// (else the first line) gives the width. The head row is the first, with options="header" (or
// %header), or when the first line holds a whole row and a blank line follows it.
function tableOf(ctx, from, to, pend) {
  const { lines } = ctx;
  const cells = [];
  let first = -1;
  let firstCount = 0;
  for (let l = from; l < to; l++) {
    const line = lines[l];
    if (BLANK.test(line) || COMMENT.test(line)) continue;
    const parts = line.split(/(?<!\\)\|/);
    const lead = parts.shift();
    if (lead.trim() && (parts.length === 0 || !CELL_SPEC.test(lead))) {
      if (cells.length) cells[cells.length - 1] += ` ${lead}`;
      else cells.push(lead);
    }
    push(cells, parts);
    if (first < 0) [first, firstCount] = [l, cells.length];
  }
  if (!cells.length) return [];
  const spec = pend.named.cols;
  const width = Math.max(1, Math.min((spec ? colsOf(spec) : 0) || firstCount, cells.length));
  const implicit = first + 1 < to && BLANK.test(lines[first + 1]) && firstCount === width;
  const head = !pend.opts.has('noheader') && (pend.opts.has('header') || implicit);
  const cell = (c) => inline(ctx, c.replace(/\\\|/g, '|').replace(/\s+/g, ' ').trim());
  const grid = [];
  for (let k = 0; k < cells.length; k += width) grid.push(Array.from({ length: width }, (_, j) => (k + j < cells.length ? cell(cells[k + j]) : [])));
  return [head ? { type: 'table', head: grid[0], rows: grid.slice(1) } : { type: 'table', rows: grid }];
}

// How many columns a cols spec names: `3`, `1,2,1`, `3*` or `2*,1`.
function colsOf(spec) {
  const s = spec.trim();
  if (/^\d{1,4}$/.test(s)) return Number(s);
  return s.split(/[,;]/).reduce((n, part) => n + (Number(/^\s*(\d{1,4})\*/.exec(part)?.[1]) || 1), 0);
}

// image::src[alt,width,height] as an image block (under :imagesdir: when relative), else null.
function imageOf(ctx, target, attrs) {
  const { pos, named } = attrList(sub(ctx, attrs));
  let src = sub(ctx, target);
  const dir = ctx.attrs.get('imagesdir');
  if (dir && !/^[a-z][\w+.-]*:|^\//i.test(src)) src = `${dir.replace(/\/+$/, '')}/${src}`;
  const href = hrefOf(src);
  if (!href) return null;
  const alt = (named.alt ?? pos[0] ?? '').trim();
  const size = {};
  for (const [key, v] of [['width', named.width ?? pos[1]], ['height', named.height ?? pos[2]]]) if (/^\d{1,6}$/.test((v ?? '').trim())) size[key] = Number(v);
  return { type: 'image', src: href, ...(alt && { alt }), ...size };
}

// Each kept kind's notice, at the path of the block that holds its words, in line order.
function noticesOf(ctx, blocks) {
  const paths = new Map();
  const walk = (list, at) =>
    list.forEach((b, k) => {
      const p = `${at}/${k}`;
      paths.set(b, p);
      if (b.slots?.body) walk(b.slots.body, `${p}/slots/body`);
      if (b.type === 'list') b.items.forEach((it, j) => it.children && walk(it.children, `${p}/items/${j}/children`));
    });
  walk(blocks, '/blocks');
  return [...ctx.seen]
    .map(([kind, { line, block }]) => ({ code: ASCIIDOC_KEPT_AS_TEXT, path: paths.get(block) ?? '/blocks', line: line + 1, lines: 1, kind, fix: `${kind} is not read as AsciiDoc; its words are kept as text` }))
    .sort((a, b) => a.line - b.line);
}

/**
 * An AsciiDoc file's text as { doc: { title?, meta?, blocks }, notices }: the doc passes validate,
 * and each notice is { code: ASCIIDOC_KEPT_AS_TEXT, path, line, lines, kind, fix }. Never throws.
 */
export function fromAsciiDoc(source) {
  const lines = str(source).replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const ctx = { lines, attrs: new Map(Object.entries(BUILT_IN)), meta: new Map(), ids: new Set(), seen: new Map(), depth: 0, inList: 0 };
  let i = 0;
  while (i < lines.length && (BLANK.test(lines[i]) || COMMENT.test(lines[i]))) i++;
  const head = DOC_TITLE.exec(lines[i] ?? '');
  let title;
  if (head) {
    // The header: the title, an author line and a revision line, then attribute entries, to a blank line.
    let said = 0;
    for (i++; i < lines.length && !BLANK.test(lines[i]); i++) {
      const m = ATTR_ENTRY.exec(lines[i]);
      if (m) {
        setAttr(ctx, m);
        said = 2;
      } else if (COMMENT.test(lines[i])) continue;
      else if (said < 2 && !ctx.meta.has(said ? 'revision' : 'author')) ctx.meta.set(said++ ? 'revision' : 'author', lines[i].trim());
      else break;
    }
    title = sub(ctx, head[1]);
  }
  const { blocks } = parse(ctx, i, lines.length);
  const doc = { ...(title !== undefined && { title }), ...(ctx.meta.size && { meta: Object.fromEntries(ctx.meta) }), blocks };
  return { doc, notices: noticesOf(ctx, blocks) };
}
