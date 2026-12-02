// SPDX-License-Identifier: Apache-2.0
// fromAsciiDoc: the common subset of AsciiDoc (Antora and Asciidoctor docs) as a doc. `= Title` is
// the doc's title, `:name: value` lines are its meta (and {name} is replaced by the value), == to
// ====== are headings 2 to 6, as Asciidoctor writes them as <h2> to <h6>. Paragraphs, * and .
// lists (nesting by marker, [start=N]), ---- and .... blocks as code, |=== tables, NOTE: and
// [NOTE] ==== as callouts with the tones > [!type] has (admonition-import.js toneOf), image:: as
// an image block, and [[id]] or [#id] as the next block's id. Inline: *bold*, _italic_, `code`,
// link:url[words], https://url[words] and <<id,words>>. Anything else keeps its words as a
// paragraph, with one ASCIIDOC_KEPT_AS_TEXT notice per kind, as the Markdown import names what it
// kept as text.

import { toneOf } from './admonition-import.js';
import { BLOCK_ID_USED } from './from-markdown.js';
import { MAX_DEPTH, safeUrl } from './util.js';

/** The code of the notice that an AsciiDoc line or block of a kind the import has no form for kept its words as a paragraph. */
export const ASCIIDOC_KEPT_AS_TEXT = 'asciidoc_kept_as_text';

const ADMONITION = /^(NOTE|TIP|IMPORTANT|WARNING|CAUTION):[ \t]+(.*)$/;
const ADMONITION_STYLES = new Set(['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION']);
const HEADING = /^(={1,6})[ \t]+(\S.*?)[ \t]*$/;
const ATTRIBUTE = /^:([\w][\w-]*)(!?):(?:[ \t]+(.*?))?[ \t]*$/;
const ANCHOR = /^\[\[([A-Za-z_:][\w:.-]*)(?:,[^\]]*)?\]\]$/;
const ATTR_LIST = /^\[([^[\]].*)?\]$/;
const LIST_ITEM = /^[ \t]*(\*{1,5}|-|\.{1,5}|\d{1,9}\.)[ \t]+(\S.*)$/;
const DELIMITER = /^(-{4,}|\.{4,}|={4,}|\*{4,}|_{4,}|\+{4,}|--)$/;
const BLOCK_MACRO = /^([a-z][\w-]*)::(\S*)\[(.*)\]$/;
const DESCRIPTION = /^\S.*?(?::{2,4}|;;)(?:[ \t]+\S.*)?$/;
const BLOCK_TITLE = /^\.([^.\s].*)$/;
// Delimited blocks whose inner blocks are read in place, each with a notice naming the frame kept out.
const FRAMES = { '*': 'sidebar block', _: 'quote block', '=': 'example block' };

const text = (value) => ({ type: 'text', value });
const NO_OPTS = Object.freeze({ positional: Object.freeze([]), named: Object.freeze({}) });
// Whether a line ends the paragraph before it: it opens a block of its own.
const opens = (line) => DELIMITER.test(line) || LIST_ITEM.test(line) || ATTR_LIST.test(line) || HEADING.test(line) || line.startsWith('|===') || line.startsWith('image::') || ADMONITION.test(line);

// A block attribute list as { positional, named }: commas outside double quotes split it.
function attrList(raw) {
  const positional = [];
  const named = {};
  for (const m of `${raw ?? ''}`.matchAll(/\s*(?:([\w-]+)\s*=\s*)?("[^"]*"|[^,]*)\s*(?:,|$)/g)) {
    if (m[0] === '') break;
    const value = m[2].replace(/^"|"$/g, '').trim();
    if (m[1]) named[m[1]] = value;
    else positional.push(value);
  }
  return { positional, named };
}

// A relative address in the doc's folder written ./ first, as the doc's links read one; else safeUrl.
const address = (href) => safeUrl(/^[\w][\w./-]*(?:#.*)?$/.test(href) && !/^[a-z][\w+.-]*:/i.test(href) ? `./${href}` : href);

// Inline AsciiDoc as inline nodes. A constrained mark opens after no word character, and holds no
// mark character of its own, so each try reads only to the next one.
const INLINE = new RegExp(
  [
    /`([^`]+)`/.source,
    /\*\*([^*]+)\*\*/.source,
    /__([^_]+)__/.source,
    /(?<![\w*])\*([^*\s](?:[^*]*[^*\s])?)\*(?![\w*])/.source,
    /(?<![\w_])_([^_\s](?:[^_]*[^_\s])?)_(?![\w_])/.source,
    /(?:link|xref):([^\s[\]]+)\[([^\]]*)\]/.source,
    /(?<![\w/])((?:https?|mailto):[^\s[\]<>]+?)(?:\[([^\]]*)\]|(?=[.,;:!?)]*(?:\s|$)))/.source,
    /<<([\w:.-]+)(?:,\s*([^>]*))?>>/.source,
  ].join('|'),
  'g',
);

function inline(s, depth = 0) {
  const out = [];
  const push = (node) => {
    const last = out.at(-1);
    if (node.type === 'text' && last?.type === 'text') last.value += node.value;
    else if (node.type !== 'text' || node.value !== '') out.push(node);
  };
  const link = (href, words) => {
    const url = href === null ? null : address(href);
    if (url === null) return push(text(words || href || ''));
    push({ type: 'link', href: url, children: words ? inline(words, depth + 1) : [text(href)] });
  };
  let at = 0;
  for (const m of s.matchAll(INLINE)) {
    push(text(s.slice(at, m.index)));
    at = m.index + m[0].length;
    if (depth > 8) push(text(m[0]));
    else if (m[1] !== undefined) push({ type: 'code', value: m[1] });
    else if (m[2] !== undefined || m[4] !== undefined) push({ type: 'strong', children: inline(m[2] ?? m[4], depth + 1) });
    else if (m[3] !== undefined || m[5] !== undefined) push({ type: 'em', children: inline(m[3] ?? m[5], depth + 1) });
    else if (m[6] !== undefined) link(m[6], m[7]);
    else if (m[8] !== undefined) link(m[8], m[9]);
    else link(`#${m[10]}`, m[11]?.trim() || m[10]);
  }
  push(text(s.slice(at)));
  return out;
}

/** An AsciiDoc text as { doc, notices }: the doc's title, meta and blocks, and what was kept as text. Never throws. */
export function fromAsciiDoc(source) {
  const lines = String(source ?? '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const attrs = {};
  const meta = {};
  const notices = [];
  const kinds = new Set();
  const ids = new Set();
  const doc = {};
  const sub = (s) => s.replace(/(\\?)\{([\w-]+)\}/g, (all, esc, name) => (esc ? all.slice(1) : Object.hasOwn(attrs, name) ? attrs[name] : all));
  const setAttr = (m) => {
    if (m[2]) (delete attrs[m[1]], delete meta[m[1]]);
    else meta[m[1]] = attrs[m[1]] = sub(m[3] ?? '');
  };

  // The header: `= Title`, an author line and a revision line, then attribute entries.
  let i = 0;
  while (i < lines.length && (lines[i].trim() === '' || /^\/\/(?!\/)/.test(lines[i]))) i++;
  const head = /^=[ \t]+(\S.*?)[ \t]*$/.exec(lines[i] ?? '');
  if (head) {
    i++;
    const plain = (l) => l !== undefined && l.trim() !== '' && !ATTRIBUTE.test(l) && !/^\/\//.test(l);
    if (plain(lines[i])) meta.author = lines[i++].replace(/\s*<[^>]*>\s*/g, ' ').replace(/;.*$/, '').trim();
    if (meta.author !== undefined && plain(lines[i])) meta.revision = lines[i++].trim();
    for (; i < lines.length && lines[i].trim() !== ''; i++) {
      const m = ATTRIBUTE.exec(lines[i]);
      if (m) setAttr(m);
    }
    doc.title = sub(head[1]);
  }

  // A run of lines as blocks. `where(n)` is the path the block read as the nth goes at.
  const read = (from, to, depth, where) => {
    const blocks = [];
    let id;
    let opts = NO_OPTS;
    let title;
    const kept = (kind, line, n = 1) => {
      if (kinds.has(kind)) return;
      kinds.add(kind);
      notices.push({ code: ASCIIDOC_KEPT_AS_TEXT, path: where(blocks.length), line: line + 1, lines: n, kind });
    };
    const add = (block) => {
      if (title !== undefined && block.type === 'callout') block = { type: 'callout', tone: block.tone, title, ...block };
      else if (title !== undefined) blocks.push({ type: 'paragraph', content: [{ type: 'em', children: inline(title) }] });
      if (id !== undefined && ids.has(id)) notices.push({ code: BLOCK_ID_USED, path: where(blocks.length), line: start + 1, lines: 1, id });
      else if (id !== undefined) (ids.add(id), (block = { type: block.type, id, ...block }));
      blocks.push(block);
      id = title = undefined;
      opts = NO_OPTS;
    };
    const para = (words) => ({ type: 'paragraph', content: inline(sub(words)) });
    // The lines of a paragraph from `at`: up to a blank line or a line that opens a block.
    const paraEnd = (at) => {
      let j = at + 1;
      while (j < to && lines[j].trim() !== '' && !opens(lines[j])) j++;
      return j;
    };
    const joined = (a, b) => lines.slice(a, b).map((l) => l.trim().replace(/[ \t]\+$/, '')).join(' ');
    let start = from;
    for (let j = from; j < to; ) {
      start = j;
      const line = lines[j];
      const style = opts.positional[0] ?? '';
      let m;
      if (line.trim() === '' || (/^\/\/(?!\/\/)/.test(line) && !/^\/{4,}$/.test(line))) j++;
      else if (/^\/{4,}$/.test(line)) {
        const close = lines.indexOf(line, j + 1);
        j = close === -1 || close >= to ? to : close + 1;
      } else if ((m = ATTRIBUTE.exec(line))) (setAttr(m), j++);
      else if ((m = ANCHOR.exec(line))) (id = m[1], j++);
      else if ((m = ATTR_LIST.exec(line))) {
        opts = attrList(m[1]);
        const first = /^([\w-]*)(?:#([\w:.-]+))?/.exec(opts.positional[0] ?? '');
        if (first[2]) (id = first[2], (opts.positional[0] = first[1]));
        if (opts.named.id) id = opts.named.id;
        j++;
      } else if ((m = BLOCK_TITLE.exec(line)) && !LIST_ITEM.test(line)) (title = sub(m[1]), j++);
      else if ((m = HEADING.exec(line))) {
        add({ type: 'heading', level: Math.max(m[1].length, 1), content: inline(sub(m[2])) });
        j++;
      } else if (DELIMITER.test(line)) {
        let close = j + 1;
        while (close < to && lines[close] !== line) close++;
        const end = Math.min(close + 1, to);
        const ch = line[0];
        if ((ch === '-' && line.length > 2) || ch === '.') {
          const lang = style === 'source' || style === '' ? opts.positional[1] || opts.named.language : undefined;
          add(lang ? { type: 'code', value: lines.slice(j + 1, close).join('\n'), lang } : { type: 'code', value: lines.slice(j + 1, close).join('\n') });
        } else if (ch === '=' && ADMONITION_STYLES.has(style) && depth + 1 < MAX_DEPTH) {
          const path = where(blocks.length);
          const inner = read(j + 1, close, depth + 1, () => path);
          const lead = inner[0]?.type === 'paragraph' && inner[0].id === undefined ? inner.shift().content : [];
          add({ type: 'callout', tone: toneOf(style), content: lead, ...(inner.length ? { slots: { body: inner } } : {}) });
        } else if (ch === '+' || depth + 1 >= MAX_DEPTH) {
          kept(ch === '+' ? 'passthrough block' : 'nesting', j, end - j);
          add({ type: 'paragraph', content: [text(lines.slice(j + 1, close).join('\n'))] });
        } else {
          // An open block (--), a sidebar, quote or example: its blocks in place.
          if (FRAMES[ch]) kept(FRAMES[ch], j, end - j);
          const base = blocks.length;
          id = title = undefined;
          opts = NO_OPTS;
          for (const b of read(j + 1, close, depth + 1, (n) => where(base + n))) blocks.push(b);
        }
        j = end;
      } else if (line.startsWith('|===')) {
        let close = j + 1;
        while (close < to && !lines[close].startsWith('|===')) close++;
        add(table(j + 1, close, opts));
        j = Math.min(close + 1, to);
      } else if ((m = /^image::([^\s[]+)\[(.*)\]$/.exec(line))) {
        const { positional: [alt, width, height], named } = attrList(m[2]);
        const dir = attrs.imagesdir && !/^[a-z][\w+.-]*:|^\//i.test(m[1]) ? `${attrs.imagesdir.replace(/\/$/, '')}/` : '';
        const src = address(sub(dir + m[1]));
        const size = (v) => (/^\d{1,9}$/.test(v ?? '') ? Number(v) : v || undefined);
        const image = { type: 'image', src, alt: named.alt ?? alt, width: size(named.width ?? width), height: size(named.height ?? height) };
        for (const k of Object.keys(image)) if (!image[k]) delete image[k];
        if (src === null) (kept('image::', j), add(para(line)));
        else add(image);
        j++;
      } else if ((m = ADMONITION.exec(line))) {
        const end = paraEnd(j);
        add({ type: 'callout', tone: toneOf(m[1]), content: inline(sub([m[2], ...lines.slice(j + 1, end).map((l) => l.trim())].join(' '))) });
        j = end;
      } else if (LIST_ITEM.test(line)) j = list(j, to, blocks, add, opts);
      else if (/^'{3,}$/.test(line)) (add({ type: 'divider' }), j++);
      else if (/^<<<$/.test(line)) j++;
      else if (/^[ \t]/.test(line)) {
        let end = j + 1;
        while (end < to && lines[end].trim() !== '') end++;
        const cut = lines.slice(j, end).reduce((n, l) => Math.min(n, /^[ \t]*/.exec(l)[0].length), Infinity);
        add({ type: 'code', value: lines.slice(j, end).map((l) => l.slice(cut)).join('\n') });
        j = end;
      } else {
        // A block macro line (ifdef::, include::, toc::) is a paragraph of its own.
        const end = (m = BLOCK_MACRO.exec(line)) ? j + 1 : paraEnd(j);
        const words = joined(j, end);
        if (m) kept(`${m[1]}::`, j);
        else if (DESCRIPTION.test(line)) kept('description list', j, end - j);
        if (ADMONITION_STYLES.has(style)) add({ type: 'callout', tone: toneOf(style), content: inline(sub(words)) });
        else add(m ? { type: 'paragraph', content: [text(sub(words))] } : para(words));
        j = end;
      }
    }
    return blocks;
  };

  // A |=== table's rows: cells split at each unescaped |, a line with no | going on with the last cell.
  const table = (from, to, opts) => {
    const cells = [];
    let firstLine = -1;
    let firstCount = 0;
    for (let j = from; j < to; j++) {
      const line = lines[j];
      if (!line.trim().startsWith('|')) {
        if (cells.length && line.trim() !== '') cells[cells.length - 1] += ` ${line.trim()}`;
        else if (line.trim() !== '') cells.push(line.trim());
        continue;
      }
      const parts = line.trim().slice(1).split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
      if (firstLine === -1) (firstLine = j, (firstCount = parts.length));
      for (const p of parts) cells.push(p);
    }
    const spec = opts.named.cols ?? '';
    const many = /^(\d+)\*/.exec(spec);
    const count = Math.max(1, many ? Number(many[1]) : spec ? spec.split(/[,;]/).length : firstCount);
    const header = /\bheader\b/.test(opts.named.options ?? '') || opts.positional.includes('%header') || (firstCount === count && lines[firstLine + 1]?.trim() === '' && !/\bnoheader\b/.test(opts.named.options ?? ''));
    const rows = [];
    for (let k = 0; k < cells.length; k += count) rows.push(Array.from({ length: count }, (_, c) => inline(sub(cells[k + c] ?? ''))));
    return header && rows.length ? { type: 'table', head: rows[0], rows: rows.slice(1) } : { type: 'table', rows };
  };

  // A list from line `from`: each marker (* ** . ..) its own level, a new marker one level in, an
  // earlier one back out to it. Lines with no marker go on with the item before them.
  const list = (from, to, blocks, add, opts) => {
    const open = [];
    const item = (content) => ({ content, children: [] });
    const finish = (l) => ({ type: 'list', ordered: l.ordered, ...(l.start !== undefined ? { start: l.start } : {}), items: l.items.map((it) => (it.children.length ? { content: it.content, children: it.children } : it.content)) });
    const close = (n) => {
      while (open.length > n) {
        const done = finish(open.pop());
        if (open.length) open.at(-1).items.at(-1).children.push(done);
        else add(done);
      }
    };
    let j = from;
    let words = null;
    const flush = () => {
      if (words !== null) open.at(-1).items.push(item(inline(sub(words))));
      words = null;
    };
    for (; j < to; j++) {
      const line = lines[j];
      const m = LIST_ITEM.exec(line);
      if (m) {
        flush();
        const marker = m[1] === '-' ? '*' : /\d/.test(m[1]) ? '.' : m[1];
        const level = open.findIndex((l) => l.marker === marker);
        if (level !== -1) close(level + 1);
        else {
          const ordered = marker[0] === '.';
          const start = !open.length && ordered && /^-?\d+$/.test(opts.named.start ?? '') && Number(opts.named.start) !== 1 ? Number(opts.named.start) : undefined;
          open.push({ marker, ordered, start, items: [] });
        }
        words = m[2];
      } else if (line.trim() === '+' || (line.trim() !== '' && words !== null && !DELIMITER.test(line) && !ATTR_LIST.test(line))) {
        if (line.trim() !== '+') words += ` ${line.trim()}`;
      } else if (line.trim() === '' && j + 1 < to && LIST_ITEM.test(lines[j + 1])) continue;
      else break;
    }
    flush();
    close(0);
    return j;
  };

  const blocks = read(i, lines.length, 0, (n) => `/blocks/${n}`);
  return { doc: { ...doc, ...(Object.keys(meta).length ? { meta } : {}), blocks }, notices };
}
