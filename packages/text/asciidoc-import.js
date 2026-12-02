// SPDX-License-Identifier: Apache-2.0
// fromAsciiDoc: an AsciiDoc page (an Antora module's .adoc) as a doc. Read line by line:
//   = Title, its author line, :name: value       the doc's title and meta; {name} replaced in the text after it
//   == to ======                                 headings, level 1 to 5; [[id]] or [#id] above a block is its id
//   * ** . .. - items, [start=N]                 lists nested by marker count
//   [source,lang] ----, ...., indented lines     code (lang kept)
//   |=== with [cols] and options="header"         a table; a first line then a blank line is its head too
//   NOTE: TIP: IMPORTANT: WARNING: CAUTION:      callouts, as are [NOTE] ==== blocks; ____ a blockquote
//   image::src[alt,width,height]                 an image block
//   *b* _i_ `c`, link:url[w], https://url[w]     marks and links; <<id,words>> and xref:page.adoc[w] links
// Anything else (ifdef::, include::, a sidebar, a passthrough, a .Title, a [style]) keeps its
// words as text, one notice per kind; // comments and //// blocks are dropped as AsciiDoc drops them.

import { toneOf } from './admonition-import.js';
import { safeUrl } from './util.js';

const HEAD = /^(={1,6})[ \t]+(\S.*)$/;
const ITEM = /^[ \t]*(\*{1,5}|\.{1,5}|-)[ \t]+(\S.*)$/;
const DELIM = /^(?:-{4,}|\.{4,}|={4,}|\*{4,}|_{4,}|\+{4,}|\/{4,}|--)$/;
const TABLE = /^\|={3,}$/;
const ANCHOR = /^\[\[([A-Za-z_:][\w:.-]*)(?:,[^\]]*)?\]\]$/;
const ATTRS = /^\[([^[\]].*)\]$/;
const TITLE = /^\.([^.\s].*)$/;
const IMAGE = /^image::([^\s[]+)\[(.*)\]$/;
const ADMON = /^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):[ \t]+(.*)$/;
const DIRECTIVE = /^([a-z]+)::\S*\[.*\]$/;
const ENTRY = /^:(!?)(\w[\w-]*)(!?):(?:[ \t]+(.*))?$/;
const ADMONITIONS = new Set(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION']);
const BUILT_IN = { nbsp: '\u00a0', sp: ' ', empty: '', amp: '&', lt: '<', gt: '>', startsb: '[', endsb: ']', vbar: '|', plus: '+', zwsp: '\u200b' };
// Delimiters whose lines are taken as written: listing, literal, passthrough and comment.
const VERBATIM = /^(?:-{4,}|\.{4,}|\+{4,}|\/{4,})$/;
const MAX_NEST = 8;

const blank = (l) => /^[ \t]*$/.test(l);
const text = (value) => ({ type: 'text', value });

/** An address as a doc link: a scheme or an in-doc form as written, a bare path as ./path. */
function address(target) {
  const t = /^[a-z][\w+.-]*:/i.test(target) || /^(?:[#?/]|\.\.?\/)/.test(target) ? target : `./${target}`;
  return safeUrl(t);
}

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') last.value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}

/* ── inline ── */

const MARKS = { '*': 'strong', _: 'em', '`': 'code' };
const WORD = /[\p{L}\p{N}_]/u;

// A link's words from inside its brackets: a trailing ^ (new window) and named attributes dropped.
const linkWords = (w) => w.replace(/,\s*\w+=.*$/, '').replace(/\^$/, '').replace(/^"(.*)"$/, '$1').trim();

function linkNode(href, words, fallback) {
  const label = words ? adocInline(words) : [];
  const children = label.length ? label : [text(fallback)];
  return href === null ? children : [{ type: 'link', href, children }];
}

/** One run of AsciiDoc text as inline nodes: marks, links and cross references. */
export function adocInline(s) {
  const out = [];
  let plain = '';
  const flush = () => void (plain && out.push(text(plain)), (plain = ''));
  const push = (nodes) => void (flush(), out.push(...nodes));
  for (let i = 0; i < s.length;) {
    const rest = s.slice(i);
    const c = s[i];
    const before = i === 0 ? '' : s[i - 1];
    if (c === '\\' && /[*_`<\\[{+#]/.test(s[i + 1] ?? '')) {
      plain += s[i + 1];
      i += 2;
      continue;
    }
    const xref = /^<<([^,>\s]+)(?:,\s*([^>]*))?>>/.exec(rest);
    if (xref) {
      const target = /[#.]/.test(xref[1]) ? xref[1] : `#${xref[1]}`;
      push(linkNode(address(target), xref[2], xref[1]));
      i += xref[0].length;
      continue;
    }
    const macro = /^(link|xref):([^\s[\]]+)\[([^\]]*)\]/.exec(rest);
    if (macro && !WORD.test(before)) {
      const target = macro[1] === 'xref' && !/[#.]/.test(macro[2]) ? `#${macro[2]}` : macro[2];
      push(linkNode(address(target), linkWords(macro[3]), macro[2]));
      i += macro[0].length;
      continue;
    }
    const url = /^(?:https?|ftp|mailto):[^\s[\]<>"]+/.exec(rest);
    if (url && !WORD.test(before)) {
      let href = url[0];
      const words = s[i + href.length] === '[' ? /^\[([^\]]*)\]/.exec(s.slice(i + href.length)) : null;
      if (!words) href = href.replace(/[.,;:!?)]+$/, '');
      const shown = href.replace(/^mailto:/, '');
      push(linkNode(safeUrl(href), words ? linkWords(words[1]) : '', shown));
      i += href.length + (words ? words[0].length : 0);
      continue;
    }
    if (Object.hasOwn(MARKS, c)) {
      // **x** anywhere; *x* where no word runs into either side.
      const double = s[i + 1] === c ? s.indexOf(c + c, i + 2) : -1;
      let at = double > i + 2 ? i + 2 : -1;
      let end = double;
      if (at === -1 && !WORD.test(before) && s[i + 1] && !/\s/.test(s[i + 1])) {
        let j = s.indexOf(c, i + 1);
        while (j !== -1 && (/\s/.test(s[j - 1]) || WORD.test(s[j + 1] ?? ''))) j = s.indexOf(c, j + 1);
        if (j > i + 1) [at, end] = [i + 1, j];
      }
      if (at !== -1) {
        const inner = s.slice(at, end);
        if (MARKS[c] === 'code') push([{ type: 'code', value: inner.replace(/^\+(.*)\+$/, '$1') }]);
        else push([{ type: MARKS[c], children: adocInline(inner) }]);
        i = end + (at - i);
        continue;
      }
    }
    plain += c;
    i += 1;
  }
  flush();
  return merge(out);
}

/* ── block attributes ── */

/** `[source#id.role%opt,java,cols="1,2"]`'s inside as { style, id, options, pos, named }. */
function attrList(s) {
  const parts = [];
  let cur = '';
  let quoted = false;
  for (const ch of s) {
    if (ch === '"') quoted = !quoted;
    if (ch === ',' && !quoted) {
      parts.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  parts.push(cur.trim());
  const named = {};
  const pos = [];
  for (const p of parts) {
    const kv = /^(\w[\w-]*)=(.*)$/.exec(p);
    if (kv) named[kv[1]] = kv[2].replace(/^"(.*)"$/, '$1');
    else pos.push(p.replace(/^"(.*)"$/, '$1'));
  }
  const short = /^([^#.%]*)((?:[#.%][^#.%]*)*)$/.exec(pos[0] ?? '') ?? ['', pos[0] ?? '', ''];
  const id = /#([^#.%]+)/.exec(short[2])?.[1];
  const options = [...short[2].matchAll(/%([^#.%]+)/g)].map((m) => m[1]);
  for (const o of `${named.options ?? ''},${named.opts ?? ''}`.split(',')) if (o.trim()) options.push(o.trim());
  return { style: short[1].trim(), id: id ?? named.id, options, pos, named };
}

// How many columns a [cols] value names: "1,2,3" is three, "3*" three, "2*,1" three.
function colCount(cols) {
  if (!cols) return 0;
  return cols.split(/[,;]/).reduce((n, c) => n + (Number(/^\s*(\d+)\*/.exec(c)?.[1]) || 1), 0);
}

/* ── blocks ── */

// Whether `line` opens something other than paragraph text, so a paragraph ends before it.
const opens = (line) => {
  const l = line.trimEnd();
  return blank(l) || HEAD.test(l) || ITEM.test(l) || DELIM.test(l) || TABLE.test(l) || ANCHOR.test(l) || ATTRS.test(l) || IMAGE.test(l) || DIRECTIVE.test(l) || l === "'''";
};

function table(body, attrs) {
  const rows = [];
  let cells = [];
  let cols = colCount(attrs.named.cols);
  const start = body.findIndex((l) => !blank(l));
  const implicit = start !== -1 && body[start].trimStart().startsWith('|') && blank(body[start + 1] ?? 'x');
  for (const line of body) {
    if (blank(line)) continue;
    const m = /^((?:\d*(?:\.\d+)?[*+])?[<^>]?(?:\.[<^>])?[aehlmsdv]?)\|(.*)$/.exec(line.trim());
    if (!m) {
      if (cells.length) cells[cells.length - 1] += ` ${line.trim()}`;
      continue;
    }
    const split = m[2].split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
    if (!cols && !rows.length && !cells.length) cols = split.length;
    cells.push(...split);
    while (cols && cells.length >= cols) rows.push(cells.splice(0, cols));
  }
  if (cells.length) rows.push([...cells, ...Array(cols - cells.length).fill('')]);
  const head = !attrs.options.includes('noheader') && (attrs.options.includes('header') || implicit) && rows.length ? rows.shift() : null;
  const inline = (row) => row.map((c) => adocInline(c));
  return { type: 'table', ...(head ? { head: inline(head) } : {}), rows: rows.map(inline) };
}

/** The list that starts at lines[i]: { block, next }. Items nest by marker, as AsciiDoc nests them. */
function readList(lines, i, start) {
  const entries = [];
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]);
    if (m) {
      entries.push({ marker: m[1], words: [m[2]] });
      i++;
      continue;
    }
    if (blank(lines[i])) {
      let j = i;
      while (j < lines.length && blank(lines[j])) j++;
      if (j < lines.length && ITEM.test(lines[j])) {
        i = j;
        continue;
      }
      break;
    }
    if (lines[i].trim() === '+' || opens(lines[i]) || ADMON.test(lines[i])) break;
    entries.at(-1).words.push(lines[i++].trim());
  }
  const list = (marker) => ({ marker, items: [] });
  const root = list(entries[0].marker);
  const stack = [root];
  for (const e of entries) {
    const k = stack.findIndex((l) => l.marker === e.marker);
    if (k !== -1) stack.length = k + 1;
    else {
      const sub = list(e.marker);
      stack.at(-1).items.at(-1).children.push(sub);
      stack.push(sub);
    }
    stack.at(-1).items.push({ content: adocInline(e.words.join(' ')), children: [] });
  }
  const toBlock = (l, top) => {
    const ordered = l.marker[0] === '.';
    const kids = (it) => (it.children.length ? { children: it.children.map((c) => toBlock(c, false)) } : {});
    const at = top && ordered && Number.isInteger(start) ? { start } : {};
    return { type: 'list', ordered, ...at, items: l.items.map((it) => (it.children.length ? { content: it.content, ...kids(it) } : it.content)) };
  };
  return { block: toBlock(root, true), next: i };
}

/**
 * `closeAfter(delim, i)`: the first line after lines[i] equal to `delim`, else lines.length (a
 * block never closed runs to the end). Every delimiter line is found in one pass, so a file full of
 * them costs linear time.
 */
function closers(lines) {
  const at = new Map();
  lines.forEach((l, k) => {
    const t = l.trimEnd();
    if (!DELIM.test(t) && !TABLE.test(t)) return;
    if (!at.has(t)) at.set(t, []);
    at.get(t).push(k);
  });
  return (delim, i) => {
    const ks = at.get(delim) ?? [];
    let [lo, hi] = [0, ks.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ks[mid] > i) hi = mid;
      else lo = mid + 1;
    }
    return lo < ks.length ? ks[lo] : lines.length;
  };
}

/**
 * AsciiDoc lines as blocks. `at(k)` is the path of the k-th block read here; `first` the 1-based
 * line of lines[0], for notices; `ctx` holds the notices and the kinds already noticed.
 */
function readBlocks(lines, first, at, ctx, depth) {
  const blocks = [];
  const closeAfter = closers(lines);
  let attrs = null;
  let id;
  let title;
  const keep = (kind, i, fix, k = Math.max(blocks.length - 1, 0)) => {
    if (ctx.seen.has(kind)) return;
    ctx.seen.add(kind);
    ctx.notices.push({ code: 'asciidoc_kept_as_text', path: at(k), line: first + i, kind, fix });
  };
  const add = (block, i) => {
    if (title !== undefined) {
      if (block.type === 'callout' && !block.title) block.title = title;
      else if (block.type === 'image' && !block.alt) block.alt = title;
      else {
        blocks.push({ type: 'paragraph', content: adocInline(title) });
        keep('block title', i, 'a .Title line has no place on this block; its words are kept as a paragraph above it');
      }
    }
    blocks.push(id ? { id, ...block } : block);
    [attrs, id, title] = [null, undefined, undefined];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trimEnd();
    if (blank(line)) { i++; continue; }
    const anchor = ANCHOR.exec(line);
    if (anchor) { id = anchor[1]; i++; continue; }
    const t = TITLE.exec(line);
    if (t && i + 1 < lines.length && !blank(lines[i + 1])) { title = t[1].trim(); i++; continue; }
    const a = ATTRS.exec(line);
    if (a) { attrs = attrList(a[1]); id = attrs.id ?? id; i++; continue; }
    const style = attrs?.style ?? '';
    const source = style === 'source' || style === 'listing' || style === 'literal' || (style === '' && attrs?.pos.length > 1 && attrs.pos[0] === '');
    const lang = source && style !== 'literal' ? attrs.pos[1] : undefined;
    const admon = ADMONITIONS.has(style) ? style : null;
    if (style && !source && !admon && style !== 'quote' && !(attrs.named.cols || attrs.options.length)) keep(`[${style}]`, i - 1, `[${style}] has no doc block; the block under it is read as written`);
    const h = HEAD.exec(line);
    if (h) { add({ type: 'heading', level: Math.max(1, h[1].length - 1), content: adocInline(h[2].trim()) }, i); i++; continue; }
    if (TABLE.test(line)) {
      const end = closeAfter(line, i);
      add(table(lines.slice(i + 1, end), attrs ?? attrList('')), i);
      i = end + 1;
      continue;
    }
    if (DELIM.test(line)) {
      const end = closeAfter(line, i);
      const body = lines.slice(i + 1, end);
      const kind = line[0];
      if (kind === '/') {
        // A //// comment block, dropped.
      } else if (kind === '.' || (kind === '-' && line.length > 2)) {
        add({ type: 'code', value: body.join('\n'), ...(lang ? { lang } : {}) }, i);
      } else if (kind === '+') {
        add({ type: 'paragraph', content: [text(body.join('\n'))] }, i);
        keep('passthrough', i, 'a ++++ passthrough has no doc block; its lines are kept as text');
      } else if (depth >= MAX_NEST) {
        add({ type: 'paragraph', content: [text(lines.slice(i, end + 1).join('\n'))] }, i);
        keep('nesting', i, `blocks nested past ${MAX_NEST} levels are kept as text`);
      } else {
        const n = blocks.length;
        if (admon) {
          const inner = readBlocks(body, first + i + 1, (k) => `${at(n)}/slots/body/${k}`, ctx, depth + 1);
          const lead = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
          add({ type: 'callout', tone: toneOf(admon), content: lead, ...(inner.length ? { slots: { body: inner } } : {}) }, i);
        } else {
          const inner = readBlocks(body, first + i + 1, (k) => at(n + k), ctx, depth + 1);
          if (kind === '_') {
            const words = inner.filter((b) => b.type === 'paragraph').map((b) => b.content);
            if (words.length) add({ type: 'blockquote', content: merge(words.flatMap((w, k) => (k ? [text(' '), ...w] : w))) }, i);
            for (const b of inner) if (b.type !== 'paragraph') blocks.push(b);
          } else {
            const name = { '=': 'example', '*': 'sidebar', '-': 'open block' }[kind];
            keep(name, i, `the ${name} has no doc block; the blocks in it are read as written`, blocks.length);
            [attrs, id, title] = [null, undefined, undefined];
            blocks.push(...inner);
          }
        }
      }
      [attrs, id, title] = [null, undefined, undefined];
      i = end + 1;
      continue;
    }
    const img = IMAGE.exec(line);
    if (img) {
      const src = address(img[1]);
      const { pos, named } = attrList(img[2]);
      const alt = named.alt ?? pos[0];
      const size = (v) => (v === undefined || v === '' ? undefined : /^\d+$/.test(v) ? Number(v) : v);
      const [width, height] = [size(named.width ?? pos[1]), size(named.height ?? pos[2])];
      if (src === null) {
        add({ type: 'paragraph', content: [text(line)] }, i);
        keep('image address', i, 'an image whose address is not http, https or a path is kept as text');
      } else add({ type: 'image', src, ...(alt ? { alt } : {}), ...(width !== undefined ? { width } : {}), ...(height !== undefined ? { height } : {}) }, i);
      i++;
      continue;
    }
    const dir = DIRECTIVE.exec(line);
    if (dir) {
      const kind = /^(?:ifn?def|ifeval|endif)$/.test(dir[1]) ? 'ifdef::' : `${dir[1]}::`;
      add({ type: 'paragraph', content: [text(line)] }, i);
      keep(kind, i, kind === 'ifdef::' ? 'ifdef::, ifndef::, ifeval:: and endif:: have no doc block; each line is kept as text and what it wraps is read' : `${kind} has no doc block; it is kept as text`);
      i++;
      continue;
    }
    if (line === "'''" || line === '<<<') { if (line === "'''") add({ type: 'divider' }, i); i++; continue; }
    if (ITEM.test(line)) {
      const { block, next } = readList(lines, i, Number(attrs?.named.start));
      add(block, i);
      i = next;
      continue;
    }
    if (/^[ \t]/.test(lines[i]) && !source && !admon) {
      // An indented paragraph is a literal block.
      const body = [];
      while (i < lines.length && !blank(lines[i])) body.push(lines[i++]);
      const cut = body.reduce((n, l) => Math.min(n, /^[ \t]*/.exec(l)[0].length), Infinity);
      add({ type: 'code', value: body.map((l) => l.slice(cut).trimEnd()).join('\n') }, i);
      continue;
    }
    const words = [line.trim()];
    for (i++; i < lines.length && !opens(lines[i]); i++) words.push(lines[i].trim());
    if (source) {
      add({ type: 'code', value: words.join('\n'), ...(lang ? { lang } : {}) }, i);
      continue;
    }
    const note = admon ? null : ADMON.exec(words[0]);
    const tone = admon ?? note?.[1];
    if (note) words[0] = note[2];
    const joined = words.map((w) => w.replace(/[ \t]\+$/, '')).join(' ');
    add(tone ? { type: 'callout', tone: toneOf(tone), content: adocInline(joined) } : { type: 'paragraph', content: adocInline(joined) }, i);
  }
  return blocks;
}

/**
 * The header and attribute entries, read in order: { title, meta, lines } with the entries and
 * comments blanked and each {name} after an entry replaced, outside verbatim blocks.
 */
function prepare(lines) {
  const attrs = new Map();
  const meta = {};
  let title;
  let open = null;
  const sub = (l) => l.replace(/(\\?)\{(\w[\w-]*)\}/g, (m, esc, name) => (esc ? m.slice(1) : attrs.has(name) ? attrs.get(name) : Object.hasOwn(BUILT_IN, name) ? BUILT_IN[name] : m));
  const head = lines.findIndex((l) => !blank(l) && !/^\/\/(?!\/\/)/.test(l));
  if (head !== -1 && /^=[ \t]+\S/.test(lines[head])) {
    title = lines[head].replace(/^=[ \t]+/, '').trim();
    lines[head] = '';
    const by = lines[head + 1];
    if (by !== undefined && !opens(by) && !ENTRY.test(by.trimEnd()) && !by.startsWith('//')) {
      meta.author = by.replace(/<[^>]*>/g, '').replace(/;.*$/, '').trim();
      lines[head + 1] = '';
    }
  }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trimEnd();
    if (open) {
      if (open[0] === '/') lines[i] = '';
      if (l === open) open = null;
      continue;
    }
    if (VERBATIM.test(l)) {
      open = l;
      if (l[0] === '/') lines[i] = '';
      continue;
    }
    if (/^\/\/(?!\/\/)/.test(l)) {
      lines[i] = '';
      continue;
    }
    const e = ENTRY.exec(l);
    if (e) {
      const name = e[2];
      if (e[1] || e[3]) {
        attrs.delete(name);
        delete meta[name];
      } else {
        const value = sub(e[4] ?? '').trim();
        attrs.set(name, value);
        meta[name] = value;
      }
      lines[i] = '';
      continue;
    }
    lines[i] = sub(lines[i]);
  }
  if (title !== undefined) title = sub(title);
  return { title, meta, lines };
}

/**
 * An AsciiDoc page's text as { doc, notices }: the doc { title?, meta?, blocks } and one notice
 * { code, path, line, kind, fix } for each kind of thing it kept as text.
 */
export function fromAsciiDoc(adoc) {
  const raw = (typeof adoc === 'string' ? adoc : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const { title, meta, lines } = prepare(raw);
  const ctx = { notices: [], seen: new Set() };
  const blocks = readBlocks(lines, 1, (k) => `/blocks/${k}`, ctx, 0);
  const doc = { ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks };
  return { doc, notices: ctx.notices };
}
