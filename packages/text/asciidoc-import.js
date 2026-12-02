// SPDX-License-Identifier: Apache-2.0
// fromAsciiDoc: an AsciiDoc file (an Antora page, a book chapter) as a doc. The common subset:
//   = Title, :name: value                  the doc's title; each attribute under meta, {name} replaced
//   == to ======                           headings, level 2 to 6 as the HTML they become
//   * ** and . .. lists                    nested by the marker's count; [start=N] on an ordered one
//   [source,lang] ----, ....               code (lang kept); a literal block or indented paragraph as code
//   |=== with [cols] and a head            a table: options="header", or a first line then a blank line
//   NOTE: TIP: IMPORTANT: WARNING: CAUTION: callouts, the tones > [!type] uses; [NOTE] on a paragraph or ==== too
//   *b* _i_ `c`, link:url[w], https://url[w], <<id,w>>   marks and links
//   image::src[alt,width,height]           an image block
//   [[id]] or [#id]                        the next block's id
// Anything else (ifdef::, include::, a .Title, a ____ or **** block, another style) keeps its words
// as text, one asciidoc_kept_as_text notice per kind; // comments and //// blocks are dropped.

import { toneOf } from './admonition-import.js';
import { safeUrl } from './util.js';

const KEPT = 'asciidoc_kept_as_text';
const ATTR = /^:(!?)([\w][\w-]*)(!?):(?:[ \t]+(.*))?$/;
const HEADING = /^(={1,6})[ \t]+(.+?)(?:[ \t]+=+)?[ \t]*$/;
const ITEM = /^[ \t]*(\*{1,5}|-|\.{1,5})[ \t]+(.*)$/;
const ADMONITION = /^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):[ \t]+(.*)$/;
const STYLES = new Set(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION']);
const DELIMITER = /^(-{4,}|\.{4,}|={4,}|\*{4,}|_{4,}|\+{4,}|\/{4,}|--|\|===)[ \t]*$/;
const ATTRIBUTES = /^\[(.*)\][ \t]*$/;
const MACRO = /^([a-z][\w-]*)::(\S*)\[(.*)\][ \t]*$/;
const blank = (l) => /^[ \t]*$/.test(l);
const text = (value) => ({ type: 'text', value });

/** An attribute list's words, `[source,java,linenums]` or `[cols="1,2",options="header"]`, as { pos, named }. */
function attrList(s) {
  const pos = [];
  const named = {};
  for (const m of s.matchAll(/[ \t]*(?:([\w-]+)[ \t]*=[ \t]*)?("([^"]*)"|'([^']*)'|[^,]*)[ \t]*(?:,|$)/g)) {
    if (m[0] === '') break;
    const value = (m[3] ?? m[4] ?? m[2]).trim();
    if (m[1]) named[m[1]] = value;
    else pos.push(value);
  }
  return { pos, named };
}

/* ── inline ── */

const merge = (nodes) => nodes.reduce((out, n) => {
  if (n.type === 'text' && out.at(-1)?.type === 'text') out.at(-1).value += n.value;
  else if (n.type !== 'text' || n.value !== '') out.push(n);
  return out;
}, []);
// A path with no scheme (link:other.adoc[…]) as ./path, as fromOrg reads [[file:x.org]]; any other address as written.
const relative = (href) => (/^[a-z][a-z0-9+.-]*:|^\/\/|^[#?./]/i.test(href) ? href : `./${href}`);
const linkOf = (href, words) => {
  const children = words.length ? words : [text(href)];
  return safeUrl(href) === null ? children : [{ type: 'link', href, children }];
};
const word = (c) => c !== undefined && /[\p{L}\p{N}_]/u.test(c);

/** One run of AsciiDoc text as inline nodes. */
function inline(s) {
  const out = [];
  let plain = '';
  const push = (...nodes) => {
    if (plain) out.push(text(plain));
    plain = '';
    out.push(...nodes);
  };
  for (let i = 0; i < s.length;) {
    const rest = s.slice(i);
    let m = /^<<([^,>\s]+)(?:,[ \t]*([^>]*))?>>/.exec(rest);
    if (m) {
      push(...linkOf(`#${m[1]}`, m[2] ? inline(m[2]) : [text(m[1])]));
      i += m[0].length;
      continue;
    }
    m = word(s[i - 1]) ? null : /^(?:link:([^\s[]+)|((?:https?|ftp):\/\/[^\s[<>]+|mailto:[^\s[<>]+))\[([^\]]*)\]/.exec(rest);
    if (m) {
      const words = m[3].replace(/^"(.*)"$/, '$1').replace(/\^$/, '');
      push(...linkOf(m[1] === undefined ? m[2] : relative(m[1]), words ? inline(words) : []));
      i += m[0].length;
      continue;
    }
    m = word(s[i - 1]) ? null : /^https?:\/\/[^\s[<>]+?(?=[.,;:!?)]*(?:\s|$))/.exec(rest);
    if (m) {
      push(...linkOf(m[0], []));
      i += m[0].length;
      continue;
    }
    const c = s[i];
    if (c === '*' || c === '_' || c === '`') {
      const double = s[i + 1] === c ? c + c : '';
      const open = double || c;
      const end = double ? s.indexOf(double, i + 2) : findClose(s, c, i);
      if (end > i + open.length && (double || !word(s[i - 1])) && !/\s/.test(s[i + open.length])) {
        const inner = s.slice(i + open.length, end);
        push(c === '`' ? { type: 'code', value: inner } : { type: c === '*' ? 'strong' : 'em', children: inline(inner) });
        i = end + open.length;
        continue;
      }
    }
    plain += c;
    i++;
  }
  push();
  return merge(out);
}

// A constrained mark's closing character after s[i]: one with no space before it and no word after it.
function findClose(s, c, i) {
  for (let j = s.indexOf(c, i + 2); j !== -1; j = s.indexOf(c, j + 1)) if (!/\s/.test(s[j - 1]) && !word(s[j + 1])) return j;
  return -1;
}

/* ── blocks ── */

/** `closeAfter(line, i)`: the first line after lines[i] that is `line` again, or -1, every delimiter indexed once. */
function closers(lines) {
  const at = new Map();
  lines.forEach((l, k) => {
    const d = l.trimEnd();
    if (DELIMITER.test(d)) (at.get(d) ?? at.set(d, []).get(d)).push(k);
  });
  return (line, i) => {
    const ks = at.get(line.trimEnd()) ?? [];
    let [lo, hi] = [0, ks.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ks[mid] > i) hi = mid;
      else lo = mid + 1;
    }
    return lo < ks.length ? ks[lo] : -1;
  };
}

/**
 * AsciiDoc lines as blocks. `at(k)` is the path of the k-th block read here, `first` the 1-based line
 * of lines[0]; `doc` holds the attributes, the ids used, the notices and the kinds noticed already.
 */
function readBlocks(lines, first, at, doc) {
  const blocks = [];
  const closeAfter = closers(lines);
  const sub = (s) => s.replace(/\{([\w-]+)\}/g, (all, name) => (Object.hasOwn(doc.attrs, name) ? doc.attrs[name] : all));
  const kept = (kind, i) => {
    if (doc.kinds.has(kind)) return;
    doc.kinds.add(kind);
    doc.notices.push({ code: KEPT, path: at(blocks.length), line: first + i, fix: `${kind} has no doc form; its words are kept as text` });
  };
  let pending = { pos: [], named: {} };
  let id;
  let title;
  let titleLine;
  const reset = () => ([pending, id, title] = [{ pos: [], named: {} }, undefined, undefined]);
  // A .Title over anything but a callout keeps its words as a paragraph before it.
  const keepTitle = () => {
    if (title === undefined) return;
    kept('a .Title line', titleLine);
    blocks.push({ type: 'paragraph', content: inline(sub(title)) });
    title = undefined;
  };
  const add = (block) => {
    if (block.type !== 'callout') keepTitle();
    if (id && !doc.ids.has(id)) {
      doc.ids.add(id);
      block.id = id;
    }
    blocks.push(block);
    reset();
  };
  const para = (words) => add({ type: 'paragraph', content: inline(sub(words)) });
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const style = pending.pos[0] ?? '';
    if (blank(line) || /^\/\/(?!\/)/.test(line) || line.trim() === '+') {
      i++;
      continue;
    }
    const anchor = /^\[\[([\w:.-]+)(?:,[^\]]*)?\]\][ \t]*$/.exec(line);
    const attrs = !anchor && ATTRIBUTES.exec(line);
    if (anchor || attrs) {
      if (anchor) id = anchor[1];
      else {
        const list = attrList(attrs[1]);
        const short = /^([\w-]*)((?:[#.%][\w:-]+)*)$/.exec(list.pos[0] ?? '');
        if (short?.[2]) {
          id = /#([\w:-]+)/.exec(short[2])?.[1] ?? id;
          if (/%header\b/.test(short[2])) list.named.options = `${list.named.options ?? ''},header`;
          list.pos[0] = short[1];
        }
        if (list.pos[0] && !['source', 'listing', 'literal', ...STYLES].includes(list.pos[0])) kept(`[${list.pos[0]}]`, i);
        pending = { pos: [...list.pos], named: { ...pending.named, ...list.named } };
      }
      i++;
      continue;
    }
    if (/^\.[^\s.]/.test(line)) {
      keepTitle();
      [title, titleLine] = [line.slice(1).trim(), i];
      i++;
      continue;
    }
    const delim = DELIMITER.exec(line.trimEnd())?.[1];
    const end = delim ? closeAfter(line, i) : -1;
    if (end !== -1) {
      const body = lines.slice(i + 1, end);
      const kind = delim[0];
      if (kind === '/') {
        // a comment block, dropped
      } else if ((kind === '-' && delim !== '--') || kind === '.') {
        const lang = ['source', 'listing'].includes(style) ? pending.pos[1] ?? pending.named.language : undefined;
        add({ type: 'code', value: body.join('\n'), ...(lang ? { lang } : {}) });
      } else if (kind === '|') add(table(body.map(sub), pending.named));
      else if (STYLES.has(style) && (kind === '=' || delim === '--')) {
        const n = blocks.length;
        const inner = readBlocks(body, first + i + 1, (k) => `${at(n)}/slots/body/${k}`, doc);
        const lead = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
        add({ type: 'callout', tone: toneOf(style), ...(title ? { title } : {}), content: lead, ...(inner.length ? { slots: { body: inner } } : {}) });
      } else if (kind === '+') {
        kept('a ++++ passthrough block', i);
        add({ type: 'code', value: body.join('\n') });
      } else {
        if (delim !== '--') kept(`a ${delim} block`, i);
        keepTitle();
        const n = blocks.length;
        blocks.push(...readBlocks(body, first + i + 1, (k) => at(n + k), doc));
        reset();
      }
      i = end + 1;
      continue;
    }
    const attr = ATTR.exec(line);
    if (attr) {
      if (attr[1] || attr[3]) delete doc.attrs[attr[2]];
      else doc.attrs[attr[2]] = sub(attr[4] ?? '');
      i++;
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      add({ type: 'heading', level: h[1].length, content: inline(sub(h[2])) });
      i++;
      continue;
    }
    const macro = MACRO.exec(line);
    const src = macro?.[1] === 'image' ? imageSrc(sub(macro[2])) : null;
    if (src !== null) {
      const { pos, named } = attrList(sub(macro[3]));
      const alt = named.alt ?? pos[0];
      const size = {};
      for (const [k, key] of [[1, 'width'], [2, 'height']]) if (/^\d{1,6}$/.test(named[key] ?? pos[k] ?? '')) size[key] = Number(named[key] ?? pos[k]);
      add({ type: 'image', src, ...(alt ? { alt } : {}), ...size });
      i++;
      continue;
    }
    if (macro || /^(?:ifn?def|ifeval|endif|include)::/.test(line)) {
      kept(`${/^[\w-]+/.exec(line)[0]}::`, i);
      para(line.trim());
      i++;
      continue;
    }
    if (ITEM.test(line)) {
      const entries = [];
      for (; i < lines.length; i++) {
        const m = ITEM.exec(lines[i]);
        if (m) entries.push({ ordered: m[1][0] === '.', depth: m[1] === '-' ? 1 : m[1].length, words: [m[2]] });
        else if (blank(lines[i]) && ITEM.test(lines[i + 1] ?? '')) continue;
        else if (blank(lines[i]) || opens(lines[i])) break;
        else entries.at(-1).words.push(lines[i].trim());
      }
      const start = Number(pending.named.start);
      for (let k = 0; k < entries.length;) {
        const { block, next } = list(entries, k, sub);
        if (k === 0 && block.ordered && Number.isSafeInteger(start) && start !== 1) block.start = start;
        add(block);
        k = next;
      }
      continue;
    }
    if (/^'{3,}[ \t]*$/.test(line)) {
      add({ type: 'divider' });
      i++;
      continue;
    }
    const words = [line];
    for (i++; i < lines.length && !blank(lines[i]) && !opens(lines[i]); i++) words.push(lines[i]);
    const admonition = ADMONITION.exec(words[0]);
    if (/^[ \t]/.test(words[0])) {
      const cut = Math.min(...words.map((w) => /^[ \t]*/.exec(w)[0].length));
      add({ type: 'code', value: words.map((w) => w.slice(cut)).join('\n') });
    } else if (admonition || STYLES.has(style)) {
      const content = inline(sub(join(admonition ? [admonition[2], ...words.slice(1)] : words)));
      add({ type: 'callout', tone: toneOf(admonition?.[1] ?? style), ...(title ? { title } : {}), content });
    } else para(join(words));
  }
  keepTitle();
  return blocks;
}

// An image's address: an allowed one, or a path with no scheme (images/a.png) as written, as fromLatex keeps one; else null.
function imageSrc(src) {
  return safeUrl(src) ?? (src === '' || /^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//') ? null : src);
}

// A paragraph's lines as one run: a ` +` hard break read as a space.
const join = (words) => words.map((w) => w.trim().replace(/[ \t]\+$/, '')).join(' ');
// Whether `line` opens something other than paragraph text, so a paragraph ends before it.
const opens = (line) => ITEM.test(line) || DELIMITER.test(line.trimEnd()) || ATTRIBUTES.test(line) || HEADING.test(line) || MACRO.test(line) || line.trim() === '+' || /^\/\//.test(line);

/** The list from entries[k]: { block, next }; an entry one deeper goes under the item before it. */
function list(entries, k, sub) {
  const { ordered, depth } = entries[k];
  const items = [];
  while (k < entries.length && entries[k].depth === depth && entries[k].ordered === ordered) {
    const content = inline(sub(join(entries[k].words)));
    const children = [];
    for (k++; k < entries.length && entries[k].depth > depth;) {
      const sub2 = list(entries, k, sub);
      children.push(sub2.block);
      k = sub2.next;
    }
    items.push(children.length ? { content, children } : content);
  }
  return { block: { type: 'list', ordered, items }, next: k };
}

/** A |=== table's lines as a table block: [cols] or the first line's cells its width; its head by options="header" or a blank line after the first. */
function table(lines, named) {
  const cells = [];
  let firstLine = 0;
  lines.forEach((l, k) => {
    if (blank(l)) return;
    const parts = l.replace(/\\\|/g, '\u0000').split('|').map((p) => p.replace(/\u0000/g, '|').trim());
    if (parts.length === 1) {
      if (cells.length) cells[cells.length - 1] += ` ${parts[0]}`;
      return;
    }
    cells.push(...parts.slice(1));
    if (k === 0) firstLine = parts.length - 1;
  });
  const cols = named.cols ?? '';
  const width = Number(/^(\d+)\*/.exec(cols)?.[1] ?? (cols ? cols.split(/[,;]/).length : 0));
  const n = width || firstLine || 1;
  const rows = [];
  for (let k = 0; k < cells.length; k += n) rows.push(Array.from({ length: n }, (_, j) => inline(cells[k + j] ?? '')));
  const options = named.options ?? '';
  const implicit = firstLine === n && blank(lines[1] ?? 'x') && !/noheader/.test(options);
  const head = (/\bheader\b/.test(options) || implicit) && rows.length > 1;
  return { type: 'table', ...(head ? { head: rows.shift() } : {}), rows };
}

/**
 * An AsciiDoc file's text as { doc, notices }: the doc { title?, meta?, blocks } (meta each
 * attribute set in the file, :author: as meta.author) and one notice { code, path, line, fix } for
 * each kind of thing it kept as text. Never throws.
 */
export function fromAsciiDoc(adoc) {
  const lines = (typeof adoc === 'string' ? adoc : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const doc = { attrs: Object.create(null), ids: new Set(), notices: [], kinds: new Set() };
  let title;
  let k = 0;
  while (k < lines.length && (blank(lines[k]) || /^\/\/(?!\/)/.test(lines[k]))) k++;
  const top = /^=[ \t]+(.+?)[ \t]*$/.exec(lines[k] ?? '');
  if (top) {
    title = top[1];
    lines[k] = '';
    // The author line under the title, "Name <mail>", read as :author: is.
    const author = lines[k + 1] ?? '';
    if (!blank(author) && !ATTR.test(author) && !opens(author) && !/^v?\d/.test(author)) {
      doc.attrs.author = author.replace(/<[^>]*>/g, '').replace(/;.*$/, '').trim();
      lines[k + 1] = '';
    }
  }
  const blocks = readBlocks(lines, 1, (n) => `/blocks/${n}`, doc);
  const meta = Object.fromEntries(Object.entries(doc.attrs));
  const out = { ...(title ? { title: title.replace(/\{([\w-]+)\}/g, (all, name) => (Object.hasOwn(meta, name) ? meta[name] : all)) } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks };
  return { doc: out, notices: doc.notices };
}
