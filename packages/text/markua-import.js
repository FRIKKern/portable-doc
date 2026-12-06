// SPDX-License-Identifier: Apache-2.0
// fromMarkua: a Leanpub Markua manuscript as a doc. Markua is Markdown with additions; one pass over the
// lines, each charged on the import's one meter (import-work.js), turns the additions into what the Markdown
// import reads, and the rest is readMarkdown's (headings, marks, links, lists, tables, fences, [^n] notes):
//   A> B> W> T> E> I> Q> D> X>    a blurb: a callout of the nearest tone (A info, B neutral, W warning,
//                                 T success, E danger, I info); Q, D and X have none: info, one notice a kind
//   {caption: "x", alt: "y"}      an attribute line: applied to the block under it. caption puts an image,
//                                 table or code in a figure; alt is an image's; title a code's file name,
//                                 format its language; id the block's id. {class: part} over a heading keeps
//                                 the heading, one notice. Any other key is dropped, one notice per key
//   {pagebreak}                   a divider
//   ![alt](resources/x.png)       an image on its line: a relative address through safeImageUrl, else its alt
//   {i: "x"}                      an index entry: dropped, one notice for all
// Doc text goes on through esc, the one escape: a < or { outside code is led by a backslash, so it stays
// text and never opens HTML, a Liquid tag or a shortcode. A block the pass makes, or an attribute it
// applies, is put in place after the parse, where a marker paragraph stands: the marker holds a run of z
// longer than any in the text, so no doc text can name one. Nothing is fetched and no file is read.

import { readMarkdown } from './heading-attrs.js';
import { budgetNotice, meterFor } from './import-work.js';
import { codeSpans } from './liquid-import.js';
import { isMap, safeImageUrl } from './util.js';

/** The code of the one notice that {class: part} headings are kept as headings. */
export const MARKUA_PART_HEADING = 'markua_part_heading';
/** The code of the notice, one per kind, that a Q>, D> or X> blurb has no tone: an info callout. */
export const MARKUA_BLURB_KIND = 'markua_blurb_kind';
/** The code of the one notice that index entries {i: "x"} were dropped. */
export const MARKUA_INDEX_DROPPED = 'markua_index_dropped';
/** The code of the notice, one per key, that an attribute the import does not read was dropped. */
export const MARKUA_ATTRIBUTE_DROPPED = 'markua_attribute_dropped';
/** The code of the one notice that images whose address is not a relative path were kept as their alt. */
export const MARKUA_IMAGE_NOT_RELATIVE = 'markua_image_not_relative';

const BLURBS = { A: 'info', B: 'neutral', W: 'warning', T: 'success', E: 'danger', I: 'info', Q: 'question', D: 'discussion', X: 'exercise' };
const BLURB = /^([ABWTEIQDX])>(?: |$)(.*)$/;
const ATTRS = /^ {0,3}\{([^{}\n]*)\}[ \t]*$/;
const PAIR = /[ \t]*([A-Za-z][\w-]*)[ \t]*(?::[ \t]*("(?:[^"\\\n]|\\.)*"|[^,]*))?[ \t]*(?:,|$)/y;
const INDEX = /\{i:[ \t]*(?:"[^"\n]*"|[^{}\n]*)\}/g;
const IMAGE = /^( {0,3})!\[([^\]\n]*)\]\(([^()\s]*)(?:[ \t]+"[^"\n]*")?\)[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const READ = new Set(['caption', 'alt', 'title', 'format', 'id', 'class', 'i', 'pagebreak']);
const ID = /^[A-Za-z][\w:.-]*$/;
const MAX_KEYS = 64;

// Charge `n` on the meter only when it fits, so the text before where it ran out is still read.
const charge = (meter, n) => meter.spent + n <= meter.limits.budget && meter.spend(n);

/** Doc text as the Markdown import shows it as written: a < or { outside a code span led by a backslash. */
export function esc(line) {
  const spans = codeSpans(line);
  let out = '';
  let at = 0;
  for (const [s, e] of [...spans, [line.length, line.length]]) {
    out += line.slice(at, s).replace(/\\[\s\S]|[<{]/g, (m) => (m.length === 2 ? m : `\\${m}`)) + line.slice(s, e);
    at = e;
  }
  return out;
}

/** An attribute line's inside as a Map of lower-case key to value (quotes off), or null when it is none. */
function attrsOf(inner) {
  const out = new Map();
  for (let at = 0; at < inner.length; at = PAIR.lastIndex) {
    PAIR.lastIndex = at;
    const m = PAIR.exec(inner);
    if (!m || PAIR.lastIndex === at) return inner.slice(at).trim() ? null : out;
    const v = m[2] ?? '';
    out.set(m[1].toLowerCase(), /^"[\s\S]*"$/.test(v) ? v.slice(1, -1).replace(/\\(.)/g, '$1') : v.trim());
  }
  return out;
}

/** A relative image address through safeImageUrl, or null: no scheme, no leading /, no .. step. */
function relative(src) {
  const s = safeImageUrl(src);
  return s && s === src && !/^[A-Za-z][\w+.-]*:|^[/\\#?]/.test(s) && !s.split(/[/\\]/).includes('..') ? s : null;
}

/**
 * A Markua manuscript's text as { doc, notices }, by the rules above; the rest is readMarkdown's, on the same
 * meter (`limits` as readMarkdown's). Where the meter runs out, the rest is kept as plain text with the budget
 * notice. Never throws.
 */
export function fromMarkua(text, limits) {
  const meter = meterFor(limits);
  const src = typeof text === 'string' ? text : '';
  meter.spend(src.length); // the run of z below, one scan of the text
  let z = 0;
  for (const m of src.matchAll(/z+/g)) z = Math.max(z, m[0].length);
  const MARK = `markua${'z'.repeat(z + 1)}`;
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out = []; // { md, at }: a line handed on and its source line (from 1)
  const entries = []; // what each marker stands for: { attrs, line, block? }
  const notices = [];
  const dropped = new Map(); // key -> its first line
  const kinds = new Map(); // blurb kind -> its first line
  const counts = { index: 0, indexLine: 0, image: 0, imageLine: 0, part: 0, partLine: 0 };
  let pending = null; // { attrs, line }: attribute lines waiting for their block
  let fence = null; // { char, len }
  let blurb = null; // the open blurb's letter
  let prevBlank = true;
  let prevCode = false; // the line before was indented code
  const put = (md, at, code = false) => {
    out.push({ md, at });
    prevBlank = md.trim() === '' || md.trim() === '>';
    prevCode = code;
  };
  const marker = (lead, entry, at) => {
    entries.push(entry);
    put(lead.trimEnd(), at);
    put(`${lead}${MARK}${entries.length - 1}`, at);
    put(lead.trimEnd(), at);
  };
  // One notice per key, for the first MAX_KEYS keys: a key a line can make up, so the notices stay few.
  const drop = (key, at) => dropped.has(key) || dropped.size >= MAX_KEYS || dropped.set(key, at);
  let n = 0;
  for (; n < lines.length; n++) {
    const line = lines[n];
    const at = n + 1;
    if (!charge(meter, line.length + 2)) break;
    const b = fence && !blurb ? null : BLURB.exec(line);
    if (blurb && b?.[1] !== blurb) {
      put('', at);
      blurb = null;
      fence = null;
    }
    if (b && !blurb) {
      blurb = b[1];
      const tone = BLURBS[blurb];
      if (!['info', 'neutral', 'warning', 'success', 'danger'].includes(tone) && !kinds.has(tone)) kinds.set(tone, at);
      if (!prevBlank) put('', at);
      put(`> [!${['question', 'discussion', 'exercise'].includes(tone) ? 'info' : tone}]`, at);
    }
    const lead = blurb ? '> ' : '';
    const rest = blurb ? b[2] : line;
    if (fence) {
      const close = FENCE.exec(rest);
      if (close && close[1][0] === fence.char && close[1].length >= fence.len && !close[2].trim()) fence = null;
      put(lead + rest, at);
      continue;
    }
    const open = FENCE.exec(rest);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) fence = { char: open[1][0], len: open[1].length };
    const attrLine = !open && ATTRS.exec(rest);
    const attrs = attrLine && attrsOf(attrLine[1]);
    if (attrs) {
      if (attrs.has('pagebreak')) {
        marker(lead, { attrs: new Map(), line: at, block: { type: 'divider' } }, at);
        attrs.delete('pagebreak');
      }
      for (const key of attrs.keys()) if (!READ.has(key)) drop(key, at);
      if (attrs.has('i')) {
        counts.index++;
        counts.indexLine ||= at;
        attrs.delete('i');
      }
      if (!attrs.size) continue;
      pending ??= { attrs: new Map(), line: at };
      for (const [key, value] of attrs) pending.attrs.set(key, value);
      continue;
    }
    if (pending?.attrs.get('class')?.toLowerCase() === 'part') {
      if (/^ {0,3}#[ \t]/.test(rest)) {
        counts.part++;
        counts.partLine ||= pending.line;
      } else drop('class', pending.line);
      pending.attrs.delete('class');
    } else if (pending?.attrs.has('class')) drop('class', pending.line);
    const image = !open && IMAGE.exec(rest);
    if (image) {
      const url = relative(image[3]);
      const alt = pending?.attrs.get('alt') ?? image[2];
      if (!url) {
        counts.image++;
        counts.imageLine ||= at;
      }
      const block = url ? { type: 'image', src: url, ...(alt ? { alt } : {}) } : alt ? { type: 'paragraph', content: [{ type: 'text', value: alt }] } : null;
      pending?.attrs.delete('alt');
      if (block) marker(lead + image[1], { attrs: pending?.attrs ?? new Map(), line: pending?.line ?? at, block }, at);
      pending = null;
      continue;
    }
    if (pending && rest.trim()) {
      if (pending.attrs.size) marker(lead + /^ {0,3}/.exec(rest)[0], pending, pending.line);
      pending = null;
    }
    let md = rest;
    if (!open && md.includes('{i:')) {
      md = md.replace(INDEX, () => {
        counts.index++;
        counts.indexLine ||= at;
        return '';
      });
    }
    const code = !open && /^(?: {4}|\t)/.test(md) && (prevBlank || prevCode);
    put(lead + (open || code ? md : esc(md)), at, code);
  }
  if (pending) for (const key of pending.attrs.keys()) drop(key, pending.line);
  // From where the meter ran out the lines go on as written, and the read keeps them as plain text.
  const handed = out.length;
  if (n < lines.length) meter.stop = Math.min(meter.stop, handed);
  const read = readMarkdown([...out.map((o) => o.md), ...lines.slice(n)].join('\n'), meter);
  const back = (k) => (typeof k.line === 'number' ? { ...k, line: k.line <= handed ? out[k.line - 1].at : k.line - handed + n } : k);
  const blocks = place(read.blocks, entries, MARK, meter, drop);
  if (counts.part) notices.push({ code: MARKUA_PART_HEADING, path: '/blocks', line: counts.partLine, count: counts.part, fix: 'a part is kept as a level 1 heading' });
  for (const [kind, line] of kinds) notices.push({ code: MARKUA_BLURB_KIND, path: '/blocks', line, kind, fix: `a ${kind} blurb is kept as an info callout` });
  if (counts.index) notices.push({ code: MARKUA_INDEX_DROPPED, path: '/blocks', line: counts.indexLine, count: counts.index, fix: 'a doc has no index entries' });
  if (counts.image) notices.push({ code: MARKUA_IMAGE_NOT_RELATIVE, path: '/blocks', line: counts.imageLine, count: counts.image, fix: 'an image is kept only from a path beside the manuscript' });
  for (const [key, line] of dropped) notices.push({ code: MARKUA_ATTRIBUTE_DROPPED, path: '/blocks', line, key, fix: `the import does not read the ${key} attribute` });
  for (const k of read.notices) notices.push(back(k));
  if (meter.over && !notices.some((k) => k.code === meter.limits.notice && k.rule === 'budget')) notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, Math.min(n + 1, lines.length), lines.length - n));
  return { doc: { blocks }, notices };
}

// The blocks with each marker paragraph replaced: by the block it made, or gone and its attributes on the
// next block. Every node walked is charged on the meter; the walk is not cut there, as the parse that made
// the nodes was within the budget and a marker left in place would show as words.
function place(blocks, entries, MARK, meter, drop) {
  const re = new RegExp(`^${MARK}(\\d+)$`);
  const markerOf = (b) => (b?.type === 'paragraph' && b.content?.length === 1 && b.content[0].type === 'text' ? re.exec(b.content[0].value.trim())?.[1] : undefined);
  const ids = new Set();
  const lists = [];
  const stack = [[blocks, 0]];
  while (stack.length) {
    const [v, depth] = stack.pop();
    meter.spend(16);
    if (Array.isArray(v)) {
      lists.push([v, depth]);
      for (const x of v) stack.push([x, depth + 1]);
    } else if (isMap(v)) {
      if (typeof v.type === 'string' && typeof v.id === 'string') ids.add(v.id);
      for (const x of Object.values(v)) if (x && typeof x === 'object') stack.push([x, depth + 1]);
    }
  }
  const apply = (b, { attrs, line }, depth) => {
    const take = (key) => {
      const v = attrs.get(key);
      attrs.delete(key);
      return v;
    };
    const title = take('title');
    const lang = take('format');
    const alt = take('alt');
    const id = take('id');
    const caption = take('caption');
    attrs.delete('i');
    let out = b;
    if (b.type === 'code' && title) out = { ...out, filename: title };
    else if (title) drop('title', line);
    if (b.type === 'code' && lang && !b.lang) out = { ...out, lang };
    else if (lang && b.type !== 'code') drop('format', line);
    if (alt && b.type === 'image') out = { ...out, alt };
    else if (alt) drop('alt', line);
    if (caption && ['image', 'table', 'code'].includes(b.type) && depth < 4) out = { type: 'figure', caption, child: out };
    else if (caption) drop('caption', line);
    if (id && ID.test(id) && !ids.has(id) && !Object.hasOwn(out, 'id')) {
      ids.add(id);
      out = { ...out, id };
    } else if (id) drop('id', line);
    for (const key of attrs.keys()) drop(key, line);
    return out;
  };
  for (const [list, depth] of lists) {
    let waiting = null;
    const kept = [];
    for (const b of list) {
      const m = markerOf(b);
      if (m !== undefined) {
        const entry = entries[Number(m)];
        if (entry.block) kept.push(apply(entry.block, entry, depth));
        else waiting = entry;
      } else if (waiting && isMap(b) && typeof b.type === 'string') {
        kept.push(apply(b, waiting, depth));
        waiting = null;
      } else kept.push(b);
    }
    if (waiting) for (const key of waiting.attrs.keys()) if (key !== 'i') drop(key, waiting.line);
    if (kept.length === list.length && kept.every((b, i) => b === list[i])) continue;
    list.length = 0;
    for (const b of kept) list.push(b);
  }
  return blocks;
}
