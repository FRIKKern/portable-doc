// SPDX-License-Identifier: Apache-2.0
// fromAsciiDoc: the common subset of an AsciiDoc (.adoc) file, as Antora and Asciidoctor write it, as a doc:
//   = Title, :name: value                    the doc's title, and each attribute into meta; {name} replaced
//   == to ======                             headings, levels 1 to 5
//   * ** - and . ..                          lists nested by marker count; [start=N] on an ordered one
//   [source,lang] ----, ...., ' indented'    code (lang kept); a literal block or paragraph as code
//   [cols=..,options="header"] |=== ... |===  a table; its head from the header option, or a first row
//                                            alone on its line followed by a blank line
//   NOTE: TIP: IMPORTANT: WARNING: CAUTION:  callouts with the tones > [!type] uses; [NOTE] ==== too
//   ____                                     a blockquote; ''' a divider
//   *b* _i_ `c` link:url[w] https://u[w] <<id,w>> xref:f.adoc#id[w]   marks and links
//   image::src[alt,width,height]             an image block (under :imagesdir:)
//   [[id]] and [#id]                         the next block's id
// Anything else (ifdef::, include::, a block title, an example or sidebar block, ...) keeps its words
// as a paragraph, or its inside as blocks, with one notice per kind; // comments are dropped.

import { MAX_DEPTH } from '@portable-doc/validate';
import { toneOf } from './admonition-import.js';
import { safeUrl } from './util.js';

const HEADING = /^(={1,6})[ \t]+(.+?)(?:[ \t]+=+)?[ \t]*$/;
const ITEM = /^[ \t]*(\*{1,5}|-|\.{1,5})[ \t]+(.*)$/;
const ATTR_ENTRY = /^:([\w-]+)(!?):(?:[ \t]+(.*))?$/;
const ANCHOR = /^\[\[([A-Za-z_][\w:.-]*)(?:,[^\]]*)?\]\]$/;
const ATTR_LIST = /^\[([^\[\]].*)?\]$/;
const MACRO = /^([a-z][\w-]*)::(\S*?)\[(.*)\]$/;
const ADMONITION = /^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):[ \t]+(.*)$/;
const DELIMITER = /^(?:-{4,}|\.{4,}|={4,}|\*{4,}|_{4,}|\+{4,}|\/{4,}|--)$/;
const DLIST = /^\S.*?(?::{2,4}|;;)(?:[ \t]+.*)?$/;
const KINDS = { '====': 'example block', '****': 'sidebar block', '--': 'open block', '++++': 'passthrough block' };

const blank = (l) => /^[ \t]*$/.test(l);
const text = (value) => ({ type: 'text', value });

/* ── inline ── */

// A link target as an address: a scheme, /, #, ./ or ../ as written; any other path as ./path.
const address = (target) => (/^(?:[a-z][\w+.-]*:|[/#]|\.\.?\/)/i.test(target) ? target : `./${target}`);
// The words of a macro's [...]: its first positional, quotes and a trailing ^ taken off.
const label = (s) => (s ?? '').replace(/^"([^"]*)".*$/, '$1').replace(/,\s*\w+=.*$/, '').replace(/\^$/, '').trim();

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') last.value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}

const MARKS = { '*': 'strong', _: 'em', '`': 'code' };
const WORD = /[\p{L}\p{N}_]/u;

/** One run of AsciiDoc text as inline nodes. */
export function adocInline(s) {
  const out = [];
  let plain = '';
  const flush = () => {
    if (plain) out.push(text(plain));
    plain = '';
  };
  const link = (href, words, size) => {
    flush();
    const url = safeUrl(href);
    const kids = words ? adocInline(words) : [text(href.replace(/^#/, ''))];
    if (url !== null) out.push({ type: 'link', href: url, children: kids });
    else for (const k of kids) out.push(k);
    return size;
  };
  for (let i = 0; i < s.length;) {
    const rest = s.slice(i);
    const prev = i ? s[i - 1] : ' ';
    const xref = /^<<([\w:.#/-]+)(?:,[ \t]*([^>]*))?>>/.exec(rest);
    if (xref) {
      i += link(xref[1].includes('#') || /\.adoc$/.test(xref[1]) ? address(xref[1]) : `#${xref[1]}`, xref[2]?.trim(), xref[0].length);
      continue;
    }
    const macro = /^(link|xref):([^\s[]+)\[([^\]]*)\]/.exec(rest);
    if (macro && !WORD.test(prev)) {
      const target = macro[1] === 'xref' && !/[#.]/.test(macro[2]) ? `#${macro[2]}` : address(macro[2]);
      i += link(target, label(macro[3]) || (macro[1] === 'xref' ? macro[2] : ''), macro[0].length);
      continue;
    }
    const url = /^(?:https?|ftp|mailto):[^\s[<>]+/.exec(rest);
    if (url && !WORD.test(prev)) {
      const bracket = /^\[([^\]]*)\]/.exec(rest.slice(url[0].length));
      const href = bracket ? url[0] : url[0].replace(/[.,;:!?)]+$/, '');
      i += link(href, bracket ? label(bracket[1]) : '', href.length + (bracket ? bracket[0].length : 0));
      continue;
    }
    const c = s[i];
    if (Object.hasOwn(MARKS, c)) {
      // `**x**` holds anywhere; `*x*` only between non-word characters.
      const pair = s[i + 1] === c;
      const j = pair ? s.indexOf(c + c, i + 3) : s.indexOf(c, i + 2);
      const fits = j !== -1 && (pair || (!WORD.test(prev) && !/\s/.test(s[i + 1]) && !/\s/.test(s[j - 1]) && !WORD.test(s[j + 1] ?? ' ')));
      if (fits) {
        flush();
        const inner = s.slice(i + (pair ? 2 : 1), j);
        out.push(MARKS[c] === 'code' ? { type: 'code', value: inner } : { type: MARKS[c], children: adocInline(inner) });
        i = j + (pair ? 2 : 1);
        continue;
      }
    }
    plain += c;
    i += 1;
  }
  flush();
  return merge(out);
}

/* ── blocks ── */

// A block attribute line's inside as { style, id, options, named, positional }: [source#id%linenums,java,cols="1,2"].
function attrList(inside) {
  const parts = (inside.match(/(?:[^,"]+|"[^"]*")+/g) ?? []).map((p) => p.trim());
  const out = { style: '', id: undefined, options: new Set(), named: {}, positional: [] };
  for (const [k, part] of parts.entries()) {
    const kv = /^([\w-]+)[ \t]*=[ \t]*"?([^"]*)"?$/.exec(part);
    if (kv) {
      out.named[kv[1]] = kv[2];
      if (kv[1] === 'options' || kv[1] === 'opts') for (const o of kv[2].split(',')) out.options.add(o.trim());
      if (kv[1] === 'id') out.id = kv[2];
      continue;
    }
    out.positional.push(part.replace(/^"|"$/g, ''));
    if (k) continue;
    const m = /^([\w-]*)((?:[#.%][\w:-]+)*)$/.exec(part);
    if (!m) continue;
    out.style = m[1];
    for (const [, sign, name] of m[2].matchAll(/([#.%])([\w:-]+)/g)) {
      if (sign === '#') out.id = name;
      if (sign === '%') out.options.add(name);
    }
  }
  return out;
}

// Whether `line` starts something other than paragraph text, so a paragraph ends before it.
const opens = (line) =>
  blank(line) || HEADING.test(line) || ITEM.test(line) || DELIMITER.test(line.trimEnd()) || line.startsWith('|===') ||
  ANCHOR.test(line) || ATTR_LIST.test(line) || MACRO.test(line) || ATTR_ENTRY.test(line) || line.startsWith('//') || /^\.[^\s.]/.test(line);

/** A |=== table's lines as a table block; `cols` from [cols=...] or its first line, `header` true, false or null (implicit). */
function table(lines, attrs, inline) {
  const spec = attrs.named.cols ?? '';
  const declared = /^\d+$/.test(spec.trim()) ? Number(spec) : spec.split(',').filter((c) => c.trim()).reduce((n, c) => n + (Number(/^(\d+)\*/.exec(c.trim())?.[1]) || 1), 0);
  const cells = [];
  let firstLine = 0;
  let implicit = false;
  lines.forEach((l, k) => {
    if (blank(l)) return;
    if (!l.trimStart().startsWith('|')) {
      if (cells.length) cells[cells.length - 1] += ` ${l.trim()}`;
      return;
    }
    const row = l.trimStart().slice(1).split('|').map((c) => c.trim());
    if (!cells.length) {
      firstLine = row.length;
      implicit = k + 1 < lines.length && blank(lines[k + 1]);
    }
    for (const c of row) cells.push(c);
  });
  const cols = declared || firstLine || 1;
  const rows = [];
  for (let k = 0; k < cells.length; k += cols) rows.push(Array.from({ length: cols }, (_, c) => inline(cells[k + c] ?? '')));
  const header = attrs.options.has('noheader') ? false : attrs.options.has('header') || (implicit && firstLine === cols);
  return header && rows.length ? { type: 'table', head: rows[0], rows: rows.slice(1) } : { type: 'table', rows };
}

/**
 * AsciiDoc lines as blocks. `at(k)` is the path of the k-th block read here; `first` the 1-based line
 * of lines[0]; `doc` holds { title, meta, attrs, notices, kinds, nesting } shared across nested reads.
 */
function readBlocks(lines, first, at, doc) {
  // Delimited blocks nested past validate's MAX_DEPTH: their lines kept as one paragraph.
  if (doc.nesting > MAX_DEPTH) {
    doc.notices.push({ code: 'asciidoc_kept_as_text', kind: 'nesting', path: at(0), line: first, fix: `blocks nest at most ${MAX_DEPTH} deep` });
    return [{ type: 'paragraph', content: [text(lines.join('\n'))] }];
  }
  doc.nesting += 1;
  const blocks = [];
  let attrs = null;
  let id;
  let title;
  let titleLine = 0;
  const sub = (s) => s.replace(/\{([\w-]+)\}/g, (all, name) => (Object.hasOwn(doc.attrs, name) ? doc.attrs[name] : all));
  const inline = (s) => adocInline(sub(s));
  const kept = (kind, i) => {
    if (doc.kinds.has(kind)) return;
    doc.kinds.add(kind);
    doc.notices.push({ code: 'asciidoc_kept_as_text', kind, path: at(Math.max(blocks.length - 1, 0)), line: first + i, fix: `${kind} has no doc block; its words are kept as text` });
  };
  // A pending .Title on anything but a callout: its words as a paragraph, noticed.
  const titled = () => {
    if (title === undefined) return;
    blocks.push({ type: 'paragraph', content: [text(title)] });
    kept('block title', titleLine);
    title = undefined;
  };
  const push = (block) => {
    if (block.type !== 'callout') titled();
    const anchor = id ?? attrs?.id;
    blocks.push(anchor ? { ...block, id: anchor } : block);
    [attrs, id, title] = [null, undefined, undefined];
  };
  const closing = (i, delim) => lines.findIndex((l, k) => k > i && l.trimEnd() === delim);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const bare = line.trimEnd();
    if (blank(line) || bare === '+' || bare === '<<<' || (line.startsWith('//') && !line.startsWith('////'))) {
      i++;
      continue;
    }
    const entry = ATTR_ENTRY.exec(line);
    if (entry) {
      if (entry[2]) delete doc.attrs[entry[1]];
      else doc.meta[entry[1]] = doc.attrs[entry[1]] = sub(entry[3] ?? '').trim();
      i++;
      continue;
    }
    const anchor = ANCHOR.exec(bare);
    if (anchor) {
      id = anchor[1];
      i++;
      continue;
    }
    const list = ATTR_LIST.exec(bare);
    if (list) {
      attrs = attrList(list[1] ?? '');
      i++;
      continue;
    }
    if (/^\.[^\s.]/.test(line)) {
      title = sub(line.slice(1).trim());
      titleLine = i++;
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      const words = h[2].replace(/^\[\[([\w:.-]+)\]\]/, (_, name) => ((id ??= name), ''));
      if (h[1].length === 1 && doc.title === undefined && !blocks.length) {
        doc.title = sub(words);
        // The line under the title, when it is no attribute, names the author.
        if (lines[i + 1] && !blank(lines[i + 1]) && !opens(lines[i + 1]) && doc.meta.author === undefined) doc.meta.author = doc.attrs.author = lines[++i].trim();
        [id, attrs] = [undefined, null];
      } else push({ type: 'heading', level: Math.max(h[1].length - 1, 1), content: inline(words) });
      i++;
      continue;
    }
    const tone = attrs && /^(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)$/.test(attrs.style) ? toneOf(attrs.style) : null;
    if (DELIMITER.test(bare) || bare === '|===') {
      const end = closing(i, bare);
      if (end !== -1) {
        const body = lines.slice(i + 1, end);
        const kind = bare === '--' ? '--' : bare.slice(0, 4);
        const style = attrs?.style;
        if (kind === '----' || kind === '....') {
          const lang = style === 'source' || (kind === '----' && attrs?.positional.length > 1) ? (attrs.positional[1] ?? doc.attrs['source-language']) : undefined;
          push({ type: 'code', value: body.join('\n'), ...(lang ? { lang } : {}) });
        } else if (kind === '|===') push(table(body, attrs ?? attrList(''), inline));
        else if (kind === '////') [attrs, id, title] = [null, undefined, undefined];
        else if (tone || kind === '____') {
          const n = blocks.length;
          const inner = readBlocks(body, first + i + 1, tone ? (k) => `${at(n)}/slots/body/${k}` : (k) => at(n + k), doc);
          if (tone) {
            const lead = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
            push({ type: 'callout', tone, ...(title ? { title } : {}), content: lead, ...(inner.length ? { slots: { body: inner } } : {}) });
          } else {
            const words = inner.filter((b) => b.type === 'paragraph').map((b) => b.content);
            if (words.length) push({ type: 'blockquote', content: merge(words.flatMap((w, k) => (k ? [text(' '), ...w] : w))) });
            for (const b of inner) if (b.type !== 'paragraph') blocks.push(b);
          }
        } else if (kind === '++++') {
          push({ type: 'paragraph', content: [text(body.join('\n'))] });
          kept(KINDS[kind], i);
        } else {
          // An example, sidebar or open block: its inside as blocks, the wrapper noticed.
          titled();
          const n = blocks.length;
          for (const b of readBlocks(body, first + i + 1, (k) => at(n + k), doc)) blocks.push(b);
          kept(KINDS[kind] ?? 'delimited block', i);
          [attrs, id] = [null, undefined];
        }
        i = end + 1;
        continue;
      }
    }
    const macro = MACRO.exec(bare);
    if (macro && macro[1] === 'image') {
      const a = attrList(macro[3]);
      const alt = a.named.alt ?? a.positional[0];
      const width = a.named.width ?? a.positional[1];
      const height = a.named.height ?? a.positional[2];
      const dir = doc.attrs.imagesdir;
      const src = safeUrl(address(dir && !/^(?:[a-z][\w+.-]*:|\/)/i.test(macro[2]) ? `${dir.replace(/\/$/, '')}/${macro[2]}` : macro[2]));
      const size = (v) => (/^\d{1,9}$/.test(v) ? Number(v) : v);
      if (src !== null) {
        push({ type: 'image', src, ...(alt ? { alt } : {}), ...(width ? { width: size(width) } : {}), ...(height ? { height: size(height) } : {}) });
        i++;
        continue;
      }
    }
    if (macro) {
      push({ type: 'paragraph', content: [text(bare)] });
      kept(`${macro[1]}::`, i);
      i++;
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      const items = [];
      while (i < lines.length) {
        const m = ITEM.exec(lines[i]);
        if (m) {
          items.push({ kind: m[1][0] === '.' ? '.' : '*', depth: m[1] === '-' ? 1 : m[1].length, words: [m[2].trim()] });
          i++;
        } else if (blank(lines[i]) || lines[i].trimEnd() === '+') {
          let j = i;
          while (j < lines.length && (blank(lines[j]) || lines[j].trimEnd() === '+')) j++;
          if (j < lines.length && ITEM.test(lines[j])) i = j;
          else break;
        } else if (!opens(lines[i])) items.at(-1).words.push(lines[i++].trim());
        else break;
      }
      const start = Number(attrs?.named.start);
      for (let k = 0; k < items.length;) {
        const { block, next } = listAt(items, k, inline);
        if (!k && block.ordered && Number.isSafeInteger(start) && start !== 1) block.start = start;
        if (!k) push(block);
        else blocks.push(block);
        k = next;
      }
      continue;
    }
    if (/^[ \t]/.test(line)) {
      const code = [];
      while (i < lines.length && !blank(lines[i])) code.push(lines[i++]);
      const cut = code.reduce((m, l) => Math.min(m, /^[ \t]*/.exec(l)[0].length), Infinity);
      push({ type: 'code', value: code.map((l) => l.slice(cut)).join('\n') });
      continue;
    }
    const words = [line.trim()];
    const at0 = i;
    for (i++; i < lines.length && !opens(lines[i]); i++) words.push(lines[i].trim());
    const joined = words.map((w) => w.replace(/[ \t]\+$/, '')).join(' ');
    const said = ADMONITION.exec(joined);
    if (said || tone) {
      push({ type: 'callout', tone: tone ?? toneOf(said[1]), ...(title ? { title } : {}), content: inline(said ? said[2] : joined) });
      continue;
    }
    push({ type: 'paragraph', content: inline(joined) });
    if (DLIST.test(words[0])) kept('description list', at0);
  }
  doc.nesting -= 1;
  return blocks;
}

/** The list whose first item is items[from]: { block, next }; deeper items nest under the item above them. */
function listAt(items, from, inline) {
  const { kind, depth } = items[from];
  const out = [];
  let i = from;
  while (i < items.length) {
    const it = items[i];
    if (it.depth === depth && it.kind === kind) {
      out.push({ content: inline(it.words.join(' ')), children: [] });
      i++;
    } else if (it.depth > depth && out.length) {
      const sub = listAt(items, i, inline);
      out.at(-1).children.push(sub.block);
      i = sub.next;
    } else break;
  }
  const list = out.map((it) => (it.children.length ? it : it.content));
  return { block: { type: 'list', ordered: kind === '.', items: list }, next: i };
}

/**
 * An AsciiDoc file's text as { doc, notices }: the doc { title?, meta?, blocks } and one notice
 * { code: 'asciidoc_kept_as_text', kind, path, line, fix } for each kind of thing it kept as text.
 */
export function fromAsciiDoc(adoc) {
  const lines = String(adoc ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const doc = { title: undefined, meta: {}, attrs: {}, notices: [], kinds: new Set(), nesting: 0 };
  const blocks = readBlocks(lines, 1, (k) => `/blocks/${k}`, doc);
  const out = { ...(doc.title ? { title: doc.title } : {}), ...(Object.keys(doc.meta).length ? { meta: doc.meta } : {}), blocks };
  return { doc: out, notices: doc.notices };
}
