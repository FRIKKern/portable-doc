// SPDX-License-Identifier: Apache-2.0
// fromAsciiDoc: an AsciiDoc page (Antora sites, many Java docs) as a doc. The common subset it reads:
//   = Title, :name: value      the doc's title and meta; each {name} after the entry is its value
//   == to ======               headings 2 to 6; [[id]] or [#id] before a block is its id
//   * and . lists              nested by marker (** in *), [start=N] on a numbered one
//   [source,lang] ----, ....   code, with its lang
//   |===                       a table: [cols] counts its columns, options="header" (or a first
//                              line followed by a blank line) makes its first row the head
//   NOTE: and [NOTE] ====      callouts, in the tones > [!type] uses (toneOf)
//   image::src[alt,w,h]        an image block; a bare name is read as ./name under :imagesdir:
//   *b* _i_ `c`, link:url[words], https://url[words], <<id,words>>, xref:target[words]
// Anything else keeps its words as a paragraph (or its blocks, for a sidebar, example or quote),
// with one ASCIIDOC_KEPT_AS_TEXT notice per kind, as the Markdown import names what it kept as text.

import { toneOf } from './admonition-import.js';
import { safeUrl } from './util.js';

/** The code of the notice that a kind of AsciiDoc the import does not read kept its words. */
export const ASCIIDOC_KEPT_AS_TEXT = 'asciidoc_kept_as_text';

const ADMONITIONS = new Set(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION']);
const SECTION = /^(={1,6})[ \t]+(\S.*?)(?:[ \t]+=+)?[ \t]*$/;
const ATTR_ENTRY = /^:(!?\w[\w-]*!?):(?:[ \t]+(.*?))?[ \t]*$/;
const ANCHOR = /^\[\[([A-Za-z_:][\w:.-]*)(?:,[^\]]*)?\]\]$/;
const BLOCK_ATTRS = /^\[([^[\]][^\]]*)?\]$/;
const BLOCK_TITLE = /^\.([^.\s].*)$/;
const LIST_ITEM = /^[ \t]*(\*{1,5}|-|\.{1,5})[ \t]+(\S.*)$/;
const ADMONITION_PARA = /^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):[ \t]+(.*)$/;
const IMAGE = /^image::([^\s[]+)\[(.*)\]$/;
const MACRO = /^([a-z][\w-]*)::(\S*)\[.*\]$/;
const DELIM = /^(-{4,}|\.{4,}|={4,}|\*{4,}|_{4,}|\+{4,}|--)$/;
const COMMENT_BLOCK = /^\/{4,}$/;
const TABLE = /^\|={3,}$/;
const CELL_SPEC = /^(?:\d+[*+])?[\d.]*[<^>]?(?:\.[<^>])?[adehlmsv]?$/;
const SCHEME = /^[a-z][\w+.-]*:/i;
const INLINE = new RegExp([
  /`(?<code>[^`]+)`/.source,
  /\*\*(?<b2>.+?)\*\*/.source,
  /(?<![\w*])\*(?<b1>\S(?:.*?\S)?)\*(?![\w*])/.source,
  /__(?<i2>.+?)__/.source,
  /(?<![\w_])_(?<i1>\S(?:.*?\S)?)_(?![\w_])/.source,
  /<<(?<xid>[\w:.-]+)(?:,[ \t]*(?<xwords>[^>]*?))?>>/.source,
  /xref:(?<xref>[^\s[]+)\[(?<xrwords>[^\]]*)\]/.source,
  /link:(?<lurl>[^\s[]+)\[(?<lwords>[^\]]*)\]/.source,
  /\b(?<url>(?:https?|mailto):[^\s[\]<>]+)(?:\[(?<uwords>[^\]]*)\])?/.source,
].join('|'), 'g');

const text = (value) => ({ type: 'text', value });
const unquote = (s) => s.trim().replace(/^(["'])(.*)\1$/, '$2');

// A comma-separated list, a comma inside double quotes kept.
function splitCommas(s) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (const c of s) {
    if (c === '"') quoted = !quoted;
    if (c === ',' && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

// A block attribute list, [style#id.role%option,second,name=value]: its positionals, named values, id and options.
function attrList(s = '') {
  const pos = [];
  const named = new Map();
  const options = new Set();
  let id = null;
  for (const part of splitCommas(s)) {
    const eq = /^[ \t]*([\w-]+)=(.*)$/.exec(part);
    if (eq) {
      const value = unquote(eq[2]);
      if (eq[1] === 'options' || eq[1] === 'opts') for (const o of value.split(',')) options.add(o.trim());
      else named.set(eq[1], value);
    } else if (pos.length === 0) {
      const [, style, rest] = /^([^#.%]*)(.*)$/s.exec(part.trim());
      for (const [, sign, name] of rest.matchAll(/([#.%])([^#.%]+)/g)) {
        if (sign === '#') id = name;
        if (sign === '%') options.add(name);
      }
      pos.push(unquote(style));
    } else pos.push(unquote(part));
  }
  return { pos, named, options, id, style: (pos[0] ?? '').toLowerCase() };
}

/** `text` read as AsciiDoc: { doc: { title?, meta?, blocks }, notices }. */
export function fromAsciiDoc(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const ctx = { attrs: new Map(), meta: new Map(), notices: [], kinds: new Map(), ids: new Set() };
  let i = 0;
  // Blank lines, // comments and attribute entries before the title.
  for (; i < lines.length; i++) {
    const entry = ATTR_ENTRY.exec(lines[i].trim());
    if (entry) setAttr(ctx, entry);
    else if (lines[i].trim() !== '' && !/^\/\/(?!\/\/)/.test(lines[i])) break;
  }
  const head = /^=[ \t]+(\S.*?)[ \t]*$/.exec(lines[i] ?? '');
  if (head) {
    const extra = ['author', 'revision'];
    for (i++; i < lines.length && lines[i].trim() !== ''; i++) {
      const line = lines[i].trim();
      const m = ATTR_ENTRY.exec(line);
      if (m) setAttr(ctx, m);
      else if (MACRO.test(line)) break;
      else if (!line.startsWith('//') && extra.length) setAttr(ctx, [line, extra.shift(), line.replace(/<[^>]*>/g, '').trim()]);
    }
  }
  const blocks = readBlocks(lines, i, lines.length, '/blocks', 0, ctx);
  const title = head ? subst(head[1], ctx) : '';
  const doc = { ...(title ? { title } : {}), ...(ctx.meta.size ? { meta: Object.fromEntries(ctx.meta) } : {}), blocks };
  return { doc, notices: ctx.notices };
}

function setAttr(ctx, [, raw, value = '']) {
  const name = raw.replace(/!/g, '').toLowerCase();
  if (raw.includes('!')) {
    ctx.attrs.delete(name);
    ctx.meta.delete(name);
    return;
  }
  const v = subst(value, ctx);
  ctx.attrs.set(name, v);
  ctx.meta.set(name, v);
}

const subst = (s, ctx) => s.replace(/\{(\w[\w-]*)\}/g, (all, n) => ctx.attrs.get(n.toLowerCase()) ?? all);

// One notice per kind kept as text: the first's place, and how many there were.
function keep(ctx, kind, path, line) {
  const seen = ctx.kinds.get(kind);
  if (seen) return void seen.count++;
  const n = { code: ASCIIDOC_KEPT_AS_TEXT, path, line, kind, count: 1, fix: `kept as text: the import does not read ${kind}` };
  ctx.kinds.set(kind, n);
  ctx.notices.push(n);
}

// Lines [from, to) as blocks; `base` and `offset` place the notices' paths.
function readBlocks(lines, from, to, base, offset, ctx) {
  const blocks = [];
  const fresh = () => ({ id: null, attrs: attrList(), title: null });
  let pend = fresh();
  const here = () => `${base}/${offset + blocks.length}`;
  const put = (block, line) => {
    if (pend.title !== null && block.type !== 'callout') blocks.push({ type: 'paragraph', content: [{ type: 'em', children: inline(pend.title, ctx) }] });
    if (pend.id !== null && ctx.ids.has(pend.id)) keep(ctx, 'repeated id', here(), line);
    else if (pend.id !== null) {
      ctx.ids.add(pend.id);
      block.id = pend.id;
    }
    blocks.push(block);
  };
  const kept = (words, kind, line) => {
    keep(ctx, kind, here(), line);
    blocks.push({ type: 'paragraph', content: [text(words)] });
  };
  const close = (at, delim) => {
    for (let j = at + 1; j < to; j++) if (lines[j].trimEnd() === delim) return j;
    return to;
  };
  // A paragraph's lines from `at`: up to a blank line, a delimiter, a table or a list item.
  const paraEnd = (at) => {
    let j = at + 1;
    while (j < to && lines[j].trim() !== '' && !DELIM.test(lines[j].trimEnd()) && !TABLE.test(lines[j].trimEnd()) && !LIST_ITEM.test(lines[j])) j++;
    return j;
  };
  const callout = (style, body, first) => {
    const at = ctx.notices.length;
    const prefix = `${here()}/slots/body`;
    const inner = typeof body === 'string' ? [] : readBlocks(lines, body[0], body[1], prefix, 0, ctx);
    let content = typeof body === 'string' ? inline(body, ctx) : [];
    if (inner[0]?.type === 'paragraph' && inner[0].id === undefined) {
      content = inner.shift().content;
      for (const n of ctx.notices.slice(at)) {
        const m = n.path.startsWith(`${prefix}/`) && /^\/(\d+)(.*)$/.exec(n.path.slice(prefix.length));
        if (m) n.path = m[1] === '0' ? `${here()}/content` : `${prefix}/${m[1] - 1}${m[2]}`;
      }
    }
    const title = pend.title === null ? {} : { title: pend.title };
    put({ type: 'callout', tone: toneOf(style), ...title, content, ...(inner.length ? { slots: { body: inner } } : {}) }, first);
  };
  let i = from;
  while (i < to) {
    const t = lines[i].trimEnd();
    const line = i + 1;
    let m;
    if (t.trim() === '') {
      i++;
      continue;
    }
    if (COMMENT_BLOCK.test(t)) {
      i = close(i, t) + 1;
      continue;
    }
    if (t.startsWith('//') || t === '+') {
      i++;
      continue;
    }
    if ((m = ATTR_ENTRY.exec(t))) {
      setAttr(ctx, m);
      i++;
      continue;
    }
    if ((m = ANCHOR.exec(t)) || (!t.startsWith('[[') && (m = BLOCK_ATTRS.exec(t)))) {
      if (t.startsWith('[[')) pend.id = m[1];
      else {
        pend.attrs = attrList(m[1]);
        if (pend.attrs.id) pend.id = pend.attrs.id;
      }
      i++;
      continue;
    }
    if ((m = BLOCK_TITLE.exec(t))) {
      pend.title = subst(m[1], ctx);
      i++;
      continue;
    }
    const style = pend.attrs.style;
    if ((m = SECTION.exec(t))) {
      const content = inline(subst(m[2], ctx), ctx);
      if (content.length) put({ type: 'heading', level: m[1].length, content }, line);
      i++;
    } else if (TABLE.test(t)) {
      const end = close(i, t);
      put(table(lines, i + 1, end, pend.attrs, ctx), line);
      i = end + 1;
    } else if (DELIM.test(t)) {
      const end = close(i, t);
      const body = lines.slice(i + 1, end);
      const lang = style === 'source' || (style === '' && pend.attrs.pos[1]) ? (pend.attrs.pos[1] || ctx.attrs.get('source-language')) : undefined;
      if ((t[0] === '-' && t !== '--') || t[0] === '.') put({ type: 'code', value: body.join('\n'), ...(lang ? { lang } : {}) }, line);
      else if ((t[0] === '=' || t === '--') && ADMONITIONS.has(style.toUpperCase())) callout(style, [i + 1, end], line);
      else if (t[0] === '+') kept(body.join('\n'), 'passthrough block', line);
      else {
        const kind = { '=': 'example block', '*': 'sidebar block', _: 'quote block' }[t[0]];
        if (kind) keep(ctx, kind, here(), line);
        blocks.push(...readBlocks(lines, i + 1, end, base, offset + blocks.length, ctx));
      }
      i = end + 1;
    } else if (/^('{3,}|<{3})$/.test(t)) {
      put({ type: 'divider' }, line);
      i++;
    } else if ((m = IMAGE.exec(t))) {
      const block = image(subst(m[1], ctx), subst(m[2], ctx), ctx);
      if (block) put(block, line);
      else kept(t, 'image with an unsafe address', line);
      i++;
    } else if ((m = MACRO.exec(t))) {
      kept(t, `${m[1]}::`, line);
      i++;
    } else if ((m = ADMONITION_PARA.exec(t))) {
      const end = paraEnd(i);
      callout(m[1], joinLines([m[2], ...lines.slice(i + 1, end)], ctx), line);
      i = end;
    } else if (LIST_ITEM.test(t)) {
      const { list, end } = readList(lines, i, to);
      const start = Number(pend.attrs.named.get('start'));
      const block = listBlock(list, ctx);
      put(list.ordered && Number.isSafeInteger(start) && start !== 1 ? { ...block, start } : block, line);
      i = end;
    } else if (['source', 'listing', 'literal'].includes(style) || /^[ \t]/.test(t)) {
      const end = literalEnd(lines, i, to);
      const body = lines.slice(i, end).map((l) => l.trimEnd());
      const indent = Math.min(...body.map((l) => /^[ \t]*/.exec(l)[0].length));
      const lang = style === 'source' ? pend.attrs.pos[1] || ctx.attrs.get('source-language') : undefined;
      put({ type: 'code', value: body.map((l) => l.slice(indent)).join('\n'), ...(lang ? { lang } : {}) }, line);
      i = end;
    } else if (ADMONITIONS.has(style.toUpperCase())) {
      const end = paraEnd(i);
      callout(style, joinLines(lines.slice(i, end), ctx), line);
      i = end;
    } else {
      const end = paraEnd(i);
      if (style) keep(ctx, `[${style}] paragraph`, here(), line);
      const content = inline(joinLines(lines.slice(i, end), ctx), ctx);
      if (content.length) put({ type: 'paragraph', content }, line);
      i = end;
    }
    pend = fresh();
  }
  return blocks;
}

const literalEnd = (lines, at, to) => {
  let j = at + 1;
  while (j < to && lines[j].trim() !== '') j++;
  return j;
};

// A paragraph's lines as one string: a line ending in ` +` is a hard break, the others join with a space.
const joinLines = (ls, ctx = undefined) => {
  const s = ls.map((l) => l.trim()).reduce((acc, l, k) => (k === 0 ? l : acc.endsWith(' +') ? `${acc.slice(0, -2)}\n${l}` : `${acc} ${l}`), '');
  return ctx ? subst(s, ctx) : s;
};

// A list from `at`: { list: { ordered, items: [{ text, children }] }, end }; a marker not seen yet nests under the last item.
function readList(lines, at, to) {
  const stack = [];
  let root = null;
  let last = null;
  let j = at;
  while (j < to) {
    const t = lines[j].trimEnd();
    if (t.trim() === '') {
      let k = j;
      while (k < to && lines[k].trim() === '') k++;
      if (k < to && LIST_ITEM.test(lines[k])) {
        j = k;
        continue;
      }
      break;
    }
    const m = LIST_ITEM.exec(t);
    if (m) {
      const depth = stack.findIndex((s) => s.marker === m[1]);
      if (depth >= 0) stack.length = depth + 1;
      else {
        const list = { ordered: m[1][0] === '.', items: [] };
        if (last) last.children.push(list);
        else root = list;
        stack.push({ marker: m[1], list });
      }
      last = { text: [m[2]], children: [] };
      stack.at(-1).list.items.push(last);
    } else if (t === '+' || SECTION.test(t) || DELIM.test(t) || TABLE.test(t) || BLOCK_ATTRS.test(t) || ANCHOR.test(t)) break;
    else last.text.push(t);
    j++;
  }
  return { list: root, end: j };
}

function listBlock(list, ctx) {
  const items = list.items.map((it) => {
    const content = inline(joinLines(it.text, ctx), ctx);
    return it.children.length ? { content, children: it.children.map((c) => listBlock(c, ctx)) } : content;
  });
  return { type: 'list', ordered: list.ordered, items };
}

// A |=== table's cells, a spec before a cell's | (2+, a, h) dropped; a line with no | at its start goes on with the cell before.
function table(lines, from, to, attrs, ctx) {
  const cells = [];
  let first = -1;
  let firstCount = 0;
  for (let j = from; j < to; j++) {
    const t = lines[j].trim();
    if (t === '') continue;
    const [pre, ...rest] = t.split(/(?<!\\)\|/).map((p) => p.replace(/\\\|/g, '|').trim());
    if (pre !== '' && !(rest.length && CELL_SPEC.test(pre))) {
      if (cells.length) cells[cells.length - 1] += ` ${pre}`;
      else cells.push(pre);
    }
    cells.push(...rest);
    if (first < 0) [first, firstCount] = [j, rest.length || 1];
  }
  const colsAttr = attrs.named.get('cols');
  const cols = colsAttr
    ? /^\s*\d+\s*$/.test(colsAttr) ? Number(colsAttr) || 1 : splitCommas(colsAttr).reduce((n, c) => n + (Number(/^\s*(\d+)\*/.exec(c)?.[1]) || 1), 0)
    : firstCount || 1;
  const header = attrs.options.has('header') ||
    (!attrs.options.has('noheader') && first >= 0 && first + 1 < to && lines[first + 1].trim() === '' && firstCount === cols);
  const rows = [];
  for (let k = 0; k < cells.length; k += cols) {
    const row = cells.slice(k, k + cols);
    while (row.length < cols) row.push('');
    rows.push(row.map((c) => inline(subst(c, ctx), ctx)));
  }
  const head = header ? rows.shift() : undefined;
  return head ? { type: 'table', head, rows } : { type: 'table', rows };
}

// image::src[alt,width,height] as an image block, or null when its address is not safe.
function image(src, list, ctx) {
  const pos = [];
  const named = new Map();
  for (const part of splitCommas(list)) {
    const eq = /^[ \t]*([\w-]+)=(.*)$/.exec(part);
    if (eq) named.set(eq[1], unquote(eq[2]));
    else pos.push(unquote(part));
  }
  const dir = ctx.attrs.get('imagesdir');
  let path = src;
  if (dir && !SCHEME.test(src) && !src.startsWith('/')) path = `${dir.replace(/\/$/, '')}/${src}`;
  const url = safeUrl(path) ?? (SCHEME.test(path) || path.startsWith('/') ? null : safeUrl(`./${path}`));
  if (url === null) return null;
  const size = (v) => (/^\d+$/.test(v) ? Number(v) : v);
  const alt = named.get('alt') ?? pos[0];
  const width = named.get('width') ?? pos[1];
  const height = named.get('height') ?? pos[2];
  return { type: 'image', src: url, ...(alt ? { alt } : {}), ...(width ? { width: size(width) } : {}), ...(height ? { height: size(height) } : {}) };
}

// A link's words: a trailing ^ (a new window) and named attributes after a comma dropped.
const linkWords = (w) => (w ?? '').replace(/,[ \t]*\w+=.*$/, '').replace(/\^$/, '').trim();

function link(href, words, ctx, depth) {
  const url = safeUrl(href);
  if (url === null) return [text(words || href)];
  return [{ type: 'link', href: url, children: words ? inline(words, ctx, depth + 1) : [text(href)] }];
}

/** A line of AsciiDoc's inline text as inline nodes: marks, code, links and cross references. */
function inline(s, ctx, depth = 0) {
  const out = [];
  const words = (w) => w && out.push(text(w));
  if (depth > 3) return s ? [text(s)] : [];
  const re = new RegExp(INLINE.source, 'g');
  let at = 0;
  let m;
  while ((m = re.exec(s))) {
    const g = m.groups;
    let end = re.lastIndex;
    const mark = (type, inner) => {
      const children = inline(inner, ctx, depth + 1);
      if (children.length) out.push({ type, children });
    };
    words(s.slice(at, m.index));
    if (g.code !== undefined) out.push({ type: 'code', value: g.code });
    else if (g.b2 !== undefined || g.b1 !== undefined) mark('strong', g.b2 ?? g.b1);
    else if (g.i2 !== undefined || g.i1 !== undefined) mark('em', g.i2 ?? g.i1);
    else if (g.xid !== undefined) out.push(...link(`#${g.xid}`, (g.xwords ?? '').trim() || g.xid, ctx, depth));
    else if (g.xref !== undefined) {
      const target = /\.adoc|#/.test(g.xref) ? (/^(#|\.{1,2}\/)/.test(g.xref) ? g.xref : `./${g.xref}`) : `#${g.xref}`;
      out.push(...link(target, linkWords(g.xrwords) || g.xref, ctx, depth));
    } else if (g.lurl !== undefined) out.push(...link(g.lurl, linkWords(g.lwords), ctx, depth));
    else {
      let url = g.url;
      if (g.uwords === undefined) {
        url = url.replace(/[.,;:!?)]+$/, '');
        end = m.index + url.length;
        re.lastIndex = end;
      }
      out.push(...link(url, linkWords(g.uwords), ctx, depth));
    }
    at = end;
  }
  words(s.slice(at));
  return out;
}
