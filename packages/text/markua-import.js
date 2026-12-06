// SPDX-License-Identifier: Apache-2.0
// A Leanpub Markua manuscript as a doc: Markdown plus Markua's additions. One pass over the lines, each
// charged on the import's one meter (import-work.js), hands Markdown on to readMarkdown on the same meter:
//   A> B> W> T> E> I> Q> D> X>   a run of lines of one kind is a callout of the nearest tone; Q, D and X
//                                have none (info, titled by kind), one notice for them
//   {caption: "x", alt: "y"}     an attribute line: applied to the block after it. caption makes an image,
//                                table or code a figure; title is a code's file name (its caption when it
//                                has none); format a code's language; alt an image's; id the block's id
//   {class: part}                on a level-one heading: kept as a heading, one notice
//   {pagebreak}                  a divider
//   {i: "x"}                     an index entry: dropped, one notice; any other key dropped, one notice per key
// Markua has no HTML, so a < outside code is text. Images keep a relative path only (no scheme, no /, no
// ..): nothing is fetched and nothing outside the manuscript's folder is read. Footnotes are readMarkdown's.

import { readMarkdown } from './heading-attrs.js';
import { meterFor } from './import-work.js';
import { codeSpans } from './liquid-import.js';
import { barePath, safeImageUrl } from './util.js';

/** The notice codes. */
export const MARKUA_PART = 'markua_part_heading';
export const MARKUA_BLURB_TONE = 'markua_blurb_no_tone';
export const MARKUA_INDEX_DROPPED = 'markua_index_dropped';
export const MARKUA_ATTRIBUTE_DROPPED = 'markua_attribute_dropped';
export const MARKUA_IMAGE_DROPPED = 'markua_image_not_relative';

const BLURBS = { A: ['neutral'], B: ['neutral'], W: ['warning'], T: ['success'], E: ['danger'], I: ['info'], Q: ['info', 'Question'], D: ['info', 'Discussion'], X: ['info', 'Exercise'] };
const BLURB = /^([ABWTEIQDX])>(?:[ \t]|$)(.*)$/;
const ATTRS = /^\{([^{}\n]*)\}[ \t]*$/;
const PAIR = /[ \t]*([A-Za-z][\w-]*)[ \t]*:[ \t]*(?:"([^"\n]*)"|'([^'\n]*)'|([^,"'\n]*))[ \t]*(?:,|$)/y;
const INDEX = /\{i:[ \t]*(?:"[^"\n]*"|[^{}\n]*)\}/g;
const OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const KEPT = new Set(['caption', 'alt', 'title', 'format', 'id']);
const FIGURED = new Set(['image', 'table', 'code']);

// Charge `n` on the meter only when it fits, so the text before where it ran out is still read.
const charge = (meter, n) => meter.spent + n <= meter.limits.budget && meter.spend(n);

/** An attribute line's keys as [key, value] pairs, or null when it is no attribute list. */
function pairsOf(inner) {
  const pairs = [];
  const body = inner.trim();
  for (let at = 0; at < body.length; at = PAIR.lastIndex) {
    PAIR.lastIndex = at;
    const m = PAIR.exec(body);
    if (!m || PAIR.lastIndex === at) return null;
    pairs.push([m[1], (m[2] ?? m[3] ?? m[4]).trim()]);
  }
  return pairs.length ? pairs : null;
}

const MARKUP = /<|!\[|\]\(([^()\s]*)\)/g;
/**
 * Markua's escape, outside code spans: a < is text (Markua has no HTML), and an image's bare path
 * (resources/x.png) goes on as ./resources/x.png, which the Markdown read keeps; `bare` gets each such path.
 */
const escape = (line, bare) => {
  if (!line.includes('<') && !line.includes('](')) return line;
  const spans = codeSpans(line);
  let image = false;
  return line.replace(MARKUP, (m, src, at) => {
    if (spans.some(([s, e]) => at >= s && at < e)) return m;
    if (m === '<') return '\\<';
    if (m === '![') return ((image = true), m);
    const bareSrc = image && barePath(src);
    image = false;
    if (!bareSrc) return m;
    bare.add(src);
    return `](./${src})`;
  });
};

/** An image address kept: safe (safeImageUrl), relative, with no .. part. */
const relative = (src) => typeof src === 'string' && safeImageUrl(src) === src && !/^(?:[a-z][\w+.-]*:|[/\\])/i.test(src) && !src.split(/[/\\]/).includes('..');

/**
 * A Markua manuscript's text as { doc, notices }, by the rules above; the rest is readMarkdown's, on the
 * same meter (`limits` as readMarkdown's). Where the meter runs out, the rest of the text is kept as plain
 * text with the budget notice. Never throws.
 */
export function fromMarkua(text, limits) {
  const meter = meterFor(limits);
  const src = typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '';
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  let tag = 0xe000;
  while (tag < 0xe0ff && src.includes(String.fromCharCode(tag))) tag++;
  const mark = String.fromCharCode(tag);
  const out = []; // { md, at }: a line handed on and its source line (from 1)
  const put = (md, at) => out.push({ md, at });
  const sets = []; // the attribute sets handed on, by their mark's number
  const notices = [];
  const firsts = new Map(); // a dropped key or kind -> its notice
  const once = (key, notice) => firsts.has(key) || (firsts.set(key, notice), notices.push(notice));
  let pending = null;
  let fence = null;
  let blurb = null; // the open run's letter
  let n = 0;
  const dropIndex = (at) => once('i', { code: MARKUA_INDEX_DROPPED, path: '/blocks', line: at, fix: 'index entries are not part of the doc' });
  // A line's index entries taken out (one notice for all) and its < kept as text.
  const bare = new Set(); // the bare image paths handed on with ./
  const inline = (line, at) => escape(line.includes('{i:') ? line.replace(INDEX, () => (dropIndex(at), '')) : line, bare);
  const flush = (at) => {
    if (!pending) return;
    sets.push(pending);
    put('', at);
    put(`${mark}${sets.length - 1}${mark}`, at);
    put('', at);
    pending = null;
  };
  for (; n < lines.length; n++) {
    const line = lines[n];
    const at = n + 1;
    if (!charge(meter, line.length + 2)) break;
    const b = BLURB.exec(line);
    // A fence open in a blurb ends with the blurb's run; one outside it keeps every line as code.
    if (fence && (!fence.blurb || b?.[1] === blurb)) {
      const body = fence.blurb ? b[2] : line;
      const c = CLOSE.exec(body);
      if (c && c[1][0] === fence.char && c[1].length >= fence.len) fence = null;
      put(body, at);
      continue;
    }
    fence = null;
    if (blurb && b?.[1] !== blurb) {
      flush(at);
      put(':::', at);
      put('', at);
      blurb = null;
    }
    if (b && !blurb) {
      flush(at);
      const [tone, title] = BLURBS[b[1]];
      if (title) once(b[1], { code: MARKUA_BLURB_TONE, path: '/blocks', line: at, kind: title, fix: `a ${title} blurb has no tone of its own; it is kept as an info callout titled ${title}` });
      put('', at);
      put(`:::${tone}${title ? ` ${title}` : ''}`, at);
      blurb = b[1];
    }
    const body = b ? b[2] : line;
    if (b && /^[ \t]*:{3,}/.test(body)) {
      put(`\\${body}`, at);
      continue;
    }
    const a = ATTRS.exec(body);
    const pairs = a && (a[1].trim() === 'pagebreak' ? 'pagebreak' : pairsOf(a[1]));
    if (pairs === 'pagebreak') {
      flush(at);
      put('', at);
      put('***', at);
      put('', at);
      continue;
    }
    if (pairs) {
      if (!charge(meter, 64 * pairs.length)) break;
      pending ??= { at };
      for (const [key, value] of pairs) {
        if (KEPT.has(key) && value) pending[key] = value;
        else if (key === 'class' && value === 'part') pending.part = true;
        else if (key === 'i') dropIndex(at);
        else once(`key ${key}`, { code: MARKUA_ATTRIBUTE_DROPPED, path: '/blocks', line: at, key, fix: `the ${key} attribute has no place in the doc` });
      }
      continue;
    }
    if (body.trim()) flush(at);
    const open = OPEN.exec(body);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = { char: open[1][0], len: open[1].length, blurb: Boolean(b) };
      put(body, at);
      continue;
    }
    put(inline(body, at), at);
  }
  if (blurb) put(':::', n);
  // From where the meter ran out the lines go on as written, and the read keeps them as plain text.
  const handed = out.length;
  if (n < lines.length) meter.stop = Math.min(meter.stop, handed);
  const read = readMarkdown([...out.map((o) => o.md), ...lines.slice(n)].join('\n'), meter);
  const back = (k) => (typeof k.line === 'number' ? { ...k, line: k.line <= handed ? out[k.line - 1].at : k.line - handed + n } : k);
  const blocks = place(read.blocks, { sets, mark, bare }, meter, notices);
  for (const k of read.notices) notices.push(back(k));
  return { doc: { blocks }, notices };
}

// Each mark paragraph taken out, its attributes applied to the block after it; images with no relative
// path taken out too. The walk to find ids is charged on the meter.
function place(top, { sets, mark, bare }, meter, notices) {
  const ids = new Set();
  const all = [top];
  for (let i = 0; i < all.length && charge(meter, 16); i++) {
    for (const b of all[i]) {
      if (typeof b?.id === 'string') ids.add(b.id);
      if (b?.type === 'callout') all.push(inside(b));
    }
  }
  const markOf = (b) => {
    const t = b?.type === 'paragraph' && b.content?.length === 1 ? b.content[0].value : null;
    return typeof t === 'string' && t.length > 2 && t[0] === mark && t.at(-1) === mark ? sets[Number(t.slice(1, -1))] : undefined;
  };
  const walk = (blocks, path) => {
    const kept = [];
    let attrs = null;
    for (const b of blocks) {
      const set = markOf(b);
      if (set) {
        attrs = set;
        continue;
      }
      let block = b;
      if (block?.type === 'callout') block = outside(block, walk(inside(block), `${path}/${kept.length}/slots/body`));
      if (block?.type === 'image' && typeof block.src === 'string' && block.src.startsWith('./') && bare.has(block.src.slice(2))) block = { ...block, src: block.src.slice(2) };
      if (block?.type === 'image' && !relative(block.src)) {
        notices.push({ code: MARKUA_IMAGE_DROPPED, path: `${path}/${kept.length}`, fix: 'only an image beside the manuscript (a relative path) is kept; its alt text stays' });
        block = block.alt ? { type: 'paragraph', content: [{ type: 'text', value: block.alt }] } : null;
      }
      if (block && attrs) block = apply(block, attrs, ids, notices, `${path}/${kept.length}`);
      attrs = null;
      if (block) kept.push(block);
    }
    return kept;
  };
  return walk(top, '/blocks');
}

// A callout's blocks: its first paragraph (content) and its body slot; and a callout with walked blocks put back.
const inside = (b) => [...(Array.isArray(b.content) && b.content.length ? [{ type: 'paragraph', content: b.content }] : []), ...(Array.isArray(b.slots?.body) ? b.slots.body : [])];
function outside(callout, blocks) {
  const { slots, ...rest } = callout;
  const lead = blocks[0]?.type === 'paragraph' && !Object.hasOwn(blocks[0], 'id');
  const body = lead ? blocks.slice(1) : blocks;
  return { ...rest, content: lead ? blocks[0].content : [], ...(body.length ? { slots: { ...slots, body } } : {}) };
}

function apply(block, attrs, ids, notices, path) {
  const b = { ...block };
  if (attrs.part) {
    if (b.type === 'heading') notices.push({ code: MARKUA_PART, path, line: attrs.at, fix: 'a part heading is kept as a heading' });
    else notices.push({ code: MARKUA_ATTRIBUTE_DROPPED, path, line: attrs.at, key: 'class', fix: 'class: part only marks a heading' });
  }
  if (attrs.alt && b.type === 'image') b.alt = attrs.alt;
  if (attrs.format && b.type === 'code') b.lang = attrs.format;
  const caption = attrs.caption ?? (b.type === 'code' ? attrs.title : undefined);
  const id = attrs.id && !Object.hasOwn(b, 'id') && !ids.has(attrs.id) ? attrs.id : null;
  if (id) ids.add(id);
  if (caption && FIGURED.has(b.type)) {
    const { id: own, ...child } = b;
    return { type: 'figure', ...((id ?? own) ? { id: id ?? own } : {}), caption, child };
  }
  return id ? { ...b, id } : b;
}
