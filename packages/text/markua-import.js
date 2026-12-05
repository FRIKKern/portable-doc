// SPDX-License-Identifier: Apache-2.0
// Markua, the manuscript markup Leanpub publishes books from, read as Markdown plus its additions. One
// pass over the lines before the Markdown import, each line charged on the import's one meter (import-work.js):
//   A> B> W> T> E> I>             a blurb run: a callout of the nearest tone (aside and blurb neutral,
//   Q> D> X>                      warning, tip success, error danger, info); a question, discussion or
//                                 exercise has no tone: neutral, one notice per kind
//   {caption: "x", alt: "y"}      an attribute line: applied to the next block. caption makes a figure of
//                                 an image, table or code; alt is the image's; title is code's file name and
//                                 format its language; id is the block's anchor; class: part on a level-one
//                                 heading keeps it a heading with one notice. Any other key, or one the
//                                 block does not take, is dropped with one notice per key.
//   {pagebreak}                   a divider
//   {i: "x"}                      an index entry: dropped, one notice for them all
//   ![alt](resources/x.png)       an image whose address is a relative path; any other is dropped, one notice
// Headings, marks, lists, quotes, tables, fences and [^n] footnotes are the Markdown import's own
// (heading-attrs.js readMarkdown). Doc text goes through esc, so a < in it never opens HTML; { } stay text.
// Nothing is fetched and no file is read.

import { readMarkdown } from './heading-attrs.js';
import { meterFor } from './import-work.js';
import { codeSpans } from './liquid-import.js';
import { barePath, isMap, safeImageUrl } from './util.js';

/** The notice that a {class: part} heading is kept as a level-one heading. */
export const MARKUA_PART = 'markua_part_heading';
/** The notice that {i: …} index entries were dropped. */
export const MARKUA_INDEX_DROPPED = 'markua_index_dropped';
/** The notice for an attribute key not kept, one per key. */
export const MARKUA_ATTRIBUTE_DROPPED = 'markua_attribute_dropped';
/** The notice for a blurb kind with no tone of its own, one per kind. */
export const MARKUA_BLURB_TONE = 'markua_blurb_no_tone';
/** The notice for images whose address is no relative path. */
export const MARKUA_IMAGE_DROPPED = 'markua_image_dropped';

const TONES = { A: 'neutral', B: 'neutral', W: 'warning', T: 'success', E: 'danger', I: 'info', Q: 'neutral', D: 'neutral', X: 'neutral' };
const NO_TONE = { Q: 'question', D: 'discussion', X: 'exercise' };
const BLURB = /^([ABWTEIQDX])>(?: ?)(.*)$/;
const OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
// One attribute: a key, and a value in double or single quotes or bare up to the next comma.
const ATTR = /[ \t]*([A-Za-z][\w-]*)[ \t]*(?::[ \t]*(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([^,"']*)))?[ \t]*(?:,|$)/y;
const INDEX = /\{i:[ \t]*(?:"[^"\n]*"|[^{}\n]*)\}/g;
const IMAGE = /^!\[([^\]\n]*)\]\(([^()\s]+)\)[ \t]*$/;
const ID = /^[\w][\w.:-]*$/;
const MAX_KEY_NOTICES = 20;

// Charge `n` on the meter only when it fits, so the text before where it ran out is still read.
const charge = (meter, n) => meter.spent + n <= meter.limits.budget && meter.spend(n);

/** Doc text as Markdown reads it back as text: a < outside a code span escaped, so it opens no HTML. */
export function esc(line) {
  if (!line.includes('<')) return line;
  const spans = line.includes('`') ? codeSpans(line) : [];
  return line.replace(/</g, (c, at) => (spans.some(([s, e]) => at >= s && at < e) ? c : '\\<'));
}

/** An attribute line's inside as a Map of key to value (true for a bare key), or null when it is none. */
function attributes(line) {
  const t = line.trim();
  if (t.length < 3 || t[0] !== '{' || t.at(-1) !== '}') return null;
  const inner = t.slice(1, -1);
  if (/[{}\n]/.test(inner) || inner.trim() === '') return null;
  const out = new Map();
  for (let at = 0; at < inner.length; ) {
    ATTR.lastIndex = at;
    const m = ATTR.exec(inner);
    if (!m || ATTR.lastIndex === at) return null;
    const value = m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : (m[3] ?? m[4]?.trim());
    out.set(m[1].toLowerCase(), value === undefined ? true : value);
    at = ATTR.lastIndex;
  }
  return out;
}

// A relative image address as the Markdown import keeps it (with ./ before a bare path), or null.
function imageSrc(src) {
  if (safeImageUrl(src) !== src || /(^|\/)\.\.(\/|$)/.test(src)) return null;
  return barePath(src) ? `./${src}` : src.startsWith('./') ? src : null;
}

/**
 * A Markua manuscript's text as { doc, notices }, by the rules above; the rest is readMarkdown's, on the
 * same meter (`limits` as readMarkdown's). Where the meter runs out, the rest of the text is kept as plain
 * text with the budget notice. Never throws.
 */
export function fromMarkua(text, limits) {
  const meter = meterFor(limits);
  const source = typeof text === 'string' ? text : '';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const notices = [];
  const out = []; // { md, at }: a line handed on and its source line (from 1)
  const push = (md, at) => out.push({ md, at });
  // A token found nowhere in the text: a paragraph of it and a number stands for an attribute line.
  let nonce = 0;
  while (charge(meter, source.length + 1) && source.includes(`MarkuaAttr${nonce}x`)) nonce++;
  const token = `MarkuaAttr${nonce}x`;
  const attached = []; // the attributes each token number stands for: { attrs, line }
  const keyNotices = new Set();
  const dropKey = (key, line) => {
    if (keyNotices.has(key) || keyNotices.size >= MAX_KEY_NOTICES) return;
    keyNotices.add(key);
    notices.push({ code: MARKUA_ATTRIBUTE_DROPPED, path: '/blocks', line, key, fix: `Markua's ${key} attribute has no place in the doc` });
  };
  let pending = null; // { attrs: Map, line }
  let fence = null;
  let blurb = null; // the letter of the blurb run open
  let index = null; // { line, count }
  let images = null; // { line, count }
  const kinds = new Set();
  let n = 0;
  for (; n < lines.length; n++) {
    const line = lines[n];
    if (!charge(meter, line.length + 2)) break;
    const at = n + 1;
    if (fence) {
      const c = CLOSE.exec(line);
      if (c && c[1][0] === fence.char && c[1].length >= fence.len) fence = null;
      push(line, at);
      continue;
    }
    const b = BLURB.exec(line);
    if (blurb && b?.[1] !== blurb) {
      blurb = null;
      push('', at);
    }
    if (b) {
      if (!blurb) {
        blurb = b[1];
        if (NO_TONE[blurb] && !kinds.has(blurb)) {
          kinds.add(blurb);
          notices.push({ code: MARKUA_BLURB_TONE, path: '/blocks', line: at, kind: NO_TONE[blurb], fix: `a ${NO_TONE[blurb]} blurb reads as a neutral callout` });
        }
        if (pending) attach(at);
        push('', at);
        push(`> [!${TONES[blurb].toUpperCase()}]`, at);
      }
      push(`> ${esc(b[2])}`, at);
      continue;
    }
    const attrs = attributes(line);
    if (attrs) {
      if (attrs.has('i')) {
        index ??= { line: at, count: 0 };
        index.count++;
        attrs.delete('i');
      }
      if (attrs.has('pagebreak')) {
        attrs.delete('pagebreak');
        push('', at);
        push('* * *', at);
        push('', at);
      }
      if (attrs.size) {
        pending ??= { attrs: new Map(), line: at };
        for (const [k, v] of attrs) pending.attrs.set(k, v);
      }
      continue;
    }
    if (line.trim() === '') {
      push(line, at);
      continue;
    }
    if (pending) attach(at);
    const open = OPEN.exec(line);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = { char: open[1][0], len: open[1].length };
      push(line, at);
      continue;
    }
    const image = IMAGE.exec(line);
    if (image) {
      const src = imageSrc(image[2]);
      if (src === null) {
        images ??= { line: at, count: 0 };
        images.count++;
        if (image[1].trim()) push(esc(image[1]), at);
      } else push(`![${image[1]}](${src})`, at);
      continue;
    }
    if (line.includes('{i:')) {
      const kept = line.replace(INDEX, () => {
        index ??= { line: at, count: 0 };
        index.count++;
        return '';
      });
      push(esc(kept), at);
    } else push(esc(line), at);
  }
  if (pending) for (const key of pending.attrs.keys()) dropKey(key, pending.line);
  if (index) notices.push({ code: MARKUA_INDEX_DROPPED, path: '/blocks', line: index.line, count: index.count, fix: 'index entries are not part of the doc' });
  if (images) notices.push({ code: MARKUA_IMAGE_DROPPED, path: '/blocks', line: images.line, count: images.count, fix: 'an image address must be a path relative to the manuscript, such as resources/x.png' });

  // A paragraph of the token stands for the attribute line before the next block.
  function attach(at) {
    push('', at);
    push(`${token}${attached.length}`, pending.line);
    push('', at);
    attached.push(pending);
    pending = null;
  }

  // From where the meter ran out the lines go on as written, and the read keeps them as plain text.
  const handed = out.length;
  if (n < lines.length) meter.stop = Math.min(meter.stop, handed);
  const read = readMarkdown([...out.map((o) => o.md), ...lines.slice(n)].join('\n'), meter);
  const back = (k) => (typeof k.line === 'number' ? { ...k, line: k.line <= handed ? out[k.line - 1]?.at ?? k.line : k.line - handed + n } : k);
  const blocks = place(read.blocks, token, attached, meter, notices, dropKey);
  for (const k of read.notices) notices.push(back(k));
  return { doc: { blocks }, notices };
}

// Every block id in `blocks`, each node walked charged on the meter.
function idsOf(blocks, meter) {
  const ids = new Set();
  const stack = [blocks];
  while (stack.length && charge(meter, 16)) {
    const v = stack.pop();
    if (Array.isArray(v)) for (const x of v) stack.push(x);
    else if (isMap(v)) {
      if (typeof v.type === 'string' && typeof v.id === 'string') ids.add(v.id);
      for (const x of Object.values(v)) if (x && typeof x === 'object') stack.push(x);
    }
  }
  return ids;
}

// The top-level blocks with each token paragraph taken out and its attributes applied to the block after it.
function place(blocks, token, attached, meter, notices, dropKey) {
  if (!attached.length) return blocks;
  const ids = idsOf(blocks, meter);
  const parted = { line: 0, count: 0 };
  const marker = (b) => {
    if (b?.type !== 'paragraph' || !Array.isArray(b.content) || b.content.length !== 1) return null;
    const v = b.content[0]?.value;
    const m = typeof v === 'string' && v.startsWith(token) ? /^\d+$/.exec(v.slice(token.length)) : null;
    return m ? attached[Number(m[0])] ?? null : null;
  };
  const kept = [];
  for (let i = 0; i < blocks.length; i++) {
    if (!charge(meter, 16)) {
      for (let j = i; j < blocks.length; j++) kept.push(blocks[j]);
      break;
    }
    const a = marker(blocks[i]);
    if (!a) {
      kept.push(blocks[i]);
      continue;
    }
    const next = blocks[i + 1];
    if (!next || marker(next)) {
      for (const key of a.attrs.keys()) dropKey(key, a.line);
      continue;
    }
    kept.push(applyTo(next, a, ids, parted, dropKey));
    i++;
  }
  if (parted.count) notices.push({ code: MARKUA_PART, path: '/blocks', line: parted.line, count: parted.count, fix: 'a part reads as a level-one heading' });
  return kept;
}

// `block` with the attribute line `a` applied: a captioned image, table or code becomes a figure.
function applyTo(block, a, ids, parted, dropKey) {
  let b = { ...block };
  let caption = null;
  let id = null;
  for (const [key, value] of a.attrs) {
    const words = typeof value === 'string' ? value : '';
    if (key === 'id' && ID.test(words) && !ids.has(words)) id = words;
    else if (key === 'caption' && words && ['image', 'table', 'code'].includes(b.type)) caption = words;
    else if (key === 'alt' && b.type === 'image') b.alt = words;
    else if (key === 'title' && words && b.type === 'code') b.filename = words;
    else if (key === 'format' && words && b.type === 'code') b.lang = words;
    else if (key === 'class' && words === 'part' && b.type === 'heading' && b.level === 1) {
      if (!parted.count++) parted.line = a.line;
    } else dropKey(key, a.line);
  }
  if (caption !== null) b = { type: 'figure', caption, child: b };
  if (id !== null) {
    ids.add(id);
    b.id = id;
  }
  return b;
}
