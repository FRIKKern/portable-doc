// SPDX-License-Identifier: Apache-2.0
// Markua (Leanpub's manuscript Markdown): Markdown plus its additions. One pass over the lines before the
// Markdown import, each line charged on the import's one meter (import-work.js):
//   A> B> W> T> E> I> Q> D> X>        a run of one kind's lines is a callout of the nearest tone; Q, D and X
//                                     (question, discussion, exercise) have none, read as info, one notice
//   {caption: "x", alt: "y"}           on a line of its own: applied to the next block. caption makes a figure
//                                     of an image, table or code; alt is an image's; title names a code
//                                     block's file (its figure caption when it has no caption); format is its
//                                     language; id the block's anchor; class: part on a heading is kept as
//                                     the heading, one notice. Any other key: one notice per key
//   {pagebreak}                        a divider
//   - ☒ done / - ☐ to do               a list whose every item leads with a box, as toMarkua writes a
//                                     checklist: a checklist, each item checked by its ☒, the box left out
//   ![alt](resources/x.png)            an image block when the address is a path in the manuscript's folder
//                                     (through safeImageUrl, never read); any other address: its words, one notice
//   {i: "x"}                           an index entry: left out, one notice
// Headings, marks, links (safeUrl), tables, code fences and [^n] footnotes are the Markdown import's own
// (heading-attrs.js readMarkdown), on the same meter. Nothing is fetched and no file is read.

import { ANY as ANY_KEY, EACH, slotPaths } from './fence-blocks.js';
import { readMarkdown } from './heading-attrs.js';
import { meterFor } from './import-work.js';
import { barePath, isMap, safeImageUrl } from './util.js';

export const MARKUA_PART = 'markua_part';
export const MARKUA_TONE_NONE = 'markua_tone_none';
export const MARKUA_ATTRIBUTE_DROPPED = 'markua_attribute_dropped';
export const MARKUA_INDEX_DROPPED = 'markua_index_dropped';
export const MARKUA_IMAGE_DROPPED = 'markua_image_dropped';

const BLURB = /^([ABWTEIQDX])> ?(.*)$/;
const TONES = { A: 'neutral', B: 'neutral', W: 'warning', T: 'tip', E: 'error', I: 'info', Q: 'info', D: 'info', X: 'info' };
const NO_TONE = new Set(['Q', 'D', 'X']);
const ATTR_LINE = /^\{(.*)\}[ \t]*$/;
const ATTR = /[ \t]*([A-Za-z][\w-]*)[ \t]*(?::[ \t]*("[^"\\]*(?:\\.[^"\\]*)*"|'[^']*'|[^,]*))?[ \t]*(?:,|$)/y;
// The alt may hold backslash escapes (toMarkua writes a [ or ] in it as \[ \]); each one reads as its character.
const IMAGE = /^!\[((?:[^\]\\\n]|\\.)*)\]\(([^)\s]+)(?:[ \t]+"[^"\n]*")?\)[ \t]*$/;
const unescapeAlt = (s) => s.replace(/\\([!-\/:-@[-`{-~])/g, '$1');
const OPEN = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/;
const CLOSE = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/;
const FIGURED = new Set(['image', 'table', 'code']);

// Charge `n` on the meter only when it fits, so the text before where it ran out is still read.
const charge = (meter, n) => meter.spent + n <= meter.limits.budget && meter.spend(n);
const unquote = (s) => (/^"[\s\S]*"$/.test(s) ? s.slice(1, -1).replace(/\\(.)/g, '$1') : /^'[\s\S]*'$/.test(s) ? s.slice(1, -1) : s);

/** An attribute line's inside as [[key, value]], or null when it is no list of keys. */
function attrsOf(inside) {
  const out = [];
  ATTR.lastIndex = 0;
  while (ATTR.lastIndex < inside.length) {
    const at = ATTR.lastIndex;
    const m = ATTR.exec(inside);
    if (!m || ATTR.lastIndex === at) return null;
    out.push([m[1].toLowerCase(), unquote((m[2] ?? '').trim())]);
  }
  return out.length ? out : null;
}

/** Percent-decode one layer of %XX escapes matching path resolution without throwing. */
const decodeOnce = (src) => src.replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

/** A path inside the manuscript's folder: no scheme, not rooted, no `..` step (plain or percent-encoded). */
const inFolder = (src) => {
  if (typeof src !== 'string' || /[<>]/.test(src) || safeImageUrl(src) === null) return false;
  const cut = src.search(/[?#]/);
  const raw = (cut < 0 ? src : src.slice(0, cut)).replace(/^\.\//, '');
  const path = decodeOnce(raw).replace(/^\.\//, '');
  const safeDecoded = path !== '' && !/[\x00-\x1f\x7f]/.test(path) && !/^[/\\.]/.test(path) && !/^[a-z][a-z0-9+.-]*:/i.test(path);
  return barePath(raw) && safeDecoded && !raw.split(/[\\/]/).includes('..') && !path.split(/[\\/]/).includes('..');
};

const IMAGE_DROP_FIX = 'an image is read only from a path in the manuscript folder; its words are kept';
const imageWords = (b) => (typeof b.alt === 'string' && b.alt.trim()) || (typeof b.src === 'string' ? b.src : '');

// Walk one schema-defined block-container path (`steps` from fence-blocks.js), copying only along changed branches.
function mapSteps(value, steps, idx, path, fn) {
  if (idx === steps.length) return fn(value, path);
  const step = steps[idx];
  if (step === EACH) {
    if (!Array.isArray(value)) return value;
    let out = null;
    for (let j = 0; j < value.length; j++) {
      const next = mapSteps(value[j], steps, idx + 1, `${path}/${j}`, fn);
      if (next !== value[j] && !out) out = value.slice(0, j);
      if (out) out.push(next);
    }
    return out ?? value;
  }
  if (!isMap(value)) return value;
  if (step === ANY_KEY) {
    let out = null;
    for (const [k, v] of Object.entries(value)) {
      const next = mapSteps(v, steps, idx + 1, `${path}/${k}`, fn);
      if (next !== v && !out) out = { ...value };
      if (out) out[k] = next;
    }
    return out ?? value;
  }
  if (!Object.hasOwn(value, step)) return value;
  const next = mapSteps(value[step], steps, idx + 1, `${path}/${step}`, fn);
  return next === value[step] ? value : { ...value, [step]: next };
}

// A box ☐ or ☒ leading an item's words, then a space or the item's end (toMarkua's empty item is the box alone).
const BOX = /^([☐☒])(?: |$)/;
const boxOf = (item) => {
  const first = (Array.isArray(item) ? item : isMap(item) && Array.isArray(item.content) ? item.content : [])[0];
  return first?.type === 'text' && !first.marks && typeof first.value === 'string' ? BOX.exec(first.value) : null;
};
// A list whose every item leads with a box, as a checklist: each item { content, checked }, its box left out and
// its children kept. One look at each item's first node; any item without a box leaves the list as read.
function checklist(list) {
  if (list.task === true || !Array.isArray(list.items) || !list.items.length) return list;
  const boxes = [];
  for (const item of list.items) {
    const box = boxOf(item);
    if (!box) return list;
    boxes.push(box);
  }
  const items = list.items.map((item, k) => {
    const [first, ...rest] = Array.isArray(item) ? item : item.content;
    const value = first.value.slice(boxes[k][0].length);
    const content = value ? [{ ...first, value }, ...rest] : rest;
    return { content, checked: boxes[k][1] === '☒', ...(isMap(item) && Array.isArray(item.children) ? { children: item.children } : {}) };
  });
  return { ...list, task: true, items };
}

// Markdown fallback readers can also emit image blocks (e.g. HTML <img>, callout bodies, expandables, ref/angled/indented links).
// Traverse only schema-defined block-container slots (slotPaths from fence-blocks.js), never data fields such as chart.series.
function sanitizeBlock(node, path, notices, line) {
  if (!isMap(node)) return node;
  const atLine = line !== undefined ? { line } : {};
  const id = typeof node.id === 'string' ? { id: node.id } : {};
  if (node.type === 'image') {
    if (inFolder(node.src)) return node;
    notices.push({ code: MARKUA_IMAGE_DROPPED, path, ...atLine, fix: IMAGE_DROP_FIX });
    return { ...id, type: 'paragraph', content: [{ type: 'text', value: imageWords(node) }] };
  }
  if (node.type === 'figure' && node.child?.type === 'image') {
    if (inFolder(node.child.src)) return node;
    notices.push({ code: MARKUA_IMAGE_DROPPED, path, ...atLine, fix: IMAGE_DROP_FIX });
    const alt = typeof node.child.alt === 'string' ? node.child.alt.trim() : '';
    const cap = typeof node.caption === 'string' ? node.caption.trim() : '';
    const text = alt && cap ? (alt === cap ? alt : `${alt} ${cap}`) : alt || cap || imageWords(node.child);
    return { ...id, type: 'paragraph', content: [{ type: 'text', value: text }] };
  }
  if (typeof node.type !== 'string') return node;
  let out = node.type === 'list' ? checklist(node) : node;
  for (const steps of slotPaths(node.type).blocks) {
    out = mapSteps(out, steps, 0, path, (b, p) => sanitizeBlock(b, p, notices));
  }
  return out;
}

// The first index in `list` (ascending) above `x`, or list.length.
function above(list, x) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] > x) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

// Index entries {i: "x"} out of a line, scanned once: an entry ends at the first } after it. A { led by
// a backslash is text (toMarkua writes a doc's { as \{), and a `code span` is kept whole, so neither
// is read as an entry. A code span closes at the next backtick run of its opener's length, found
// by a binary search over the line's runs, so the scan stays O(n log n) on any line.
function dropIndex(line, found) {
  if (!line.includes('{i:')) return line;
  const runs = new Map(); // backtick run length -> its start positions, ascending
  for (let i = 0; i < line.length; ) {
    if (line[i] !== '`') {
      i++;
      continue;
    }
    let j = i;
    while (line[j] === '`') j++;
    if (!runs.has(j - i)) runs.set(j - i, []);
    runs.get(j - i).push(i);
    i = j;
  }
  let out = '';
  let from = 0;
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === '\\') {
      i += 2;
    } else if (ch === '`') {
      let j = i;
      while (line[j] === '`') j++;
      // A run's tail after an escaped backtick opens with its own length; the closer is a whole run.
      const starts = runs.get(j - i) ?? [];
      const k = above(starts, j - 1);
      i = k < starts.length ? starts[k] + (j - i) : j;
    } else if (ch === '{' && line.startsWith('{i:', i)) {
      const end = line.indexOf('}', i);
      if (end < 0) break;
      out += line.slice(from, i);
      from = i = end + 1;
      found.n++;
    } else i++;
  }
  return out + line.slice(from);
}

/**
 * A Markua manuscript's text as { doc, notices }, by the rules above; the rest is readMarkdown's, on the
 * same meter (`limits` as readMarkdown's). Where the meter runs out, the rest of the text is kept as plain
 * text with the budget notice. Never throws.
 */
export function fromMarkua(text, limits) {
  const meter = meterFor(limits);
  const src = typeof text === 'string' ? text : '';
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  // A private-use character the text does not hold marks the lines this pass hands on in its place.
  let c = '';
  if (/[-]/.test(src)) {
    const seen = new Set();
    for (const m of src.matchAll(/[-]/g)) if (charge(meter, 1)) seen.add(m[0]);
    while (seen.has(c) && c < '') c = String.fromCharCode(c.charCodeAt(0) + 1);
  }
  const out = []; // { md, at }: a line handed on and its source line (from 1)
  const marks = []; // what a marked line stands for: { attrs, line } | { block, line }
  const push = (md, at) => out.push({ md, at });
  const mark = (m, at) => {
    push('', at);
    push(`${c}${marks.length}${c}`, at);
    push('', at);
    marks.push(m);
  };
  const noTone = new Map();
  const index = { n: 0, line: 0 };
  let fence = null;
  let blurb = null;
  let attrs = null; // the attribute mark the lines since it may add to
  let n = 0;
  for (; n < lines.length; n++) {
    const line = lines[n];
    const at = n + 1;
    if (!charge(meter, line.length + 2)) break;
    if (fence) {
      const close = CLOSE.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      push(line, at);
      continue;
    }
    const b = BLURB.exec(line);
    if (b) {
      if (b[1] !== blurb) {
        push('', at);
        push(`> [!${TONES[b[1]]}]`, at);
        if (NO_TONE.has(b[1]) && !noTone.has(b[1])) noTone.set(b[1], at);
      }
      blurb = b[1];
      attrs = null;
      push(`> ${b[2]}`, at);
      continue;
    }
    if (blurb) push('', at);
    blurb = null;
    if (line.trim() === '') {
      push(line, at);
      continue;
    }
    const a = ATTR_LINE.exec(line);
    const list = a && (/^[ \t]*pagebreak[ \t]*$/i.test(a[1]) ? 'pagebreak' : attrsOf(a[1]));
    if (list === 'pagebreak') {
      attrs = null;
      mark({ block: { type: 'divider' }, line: at }, at);
      continue;
    }
    if (list) {
      if (attrs) {
        for (const kv of list) attrs.attrs.push(kv);
        push('', at);
      } else mark((attrs = { attrs: list, line: at }), at);
      continue;
    }
    attrs = null;
    const image = IMAGE.exec(line);
    if (image) {
      const [, rawAlt, rawAddr] = image;
      const alt = unescapeAlt(rawAlt);
      const address = rawAddr.startsWith('<') && rawAddr.endsWith('>') ? rawAddr.slice(1, -1) : rawAddr;
      const src = inFolder(address) ? safeImageUrl(address) : address;
      mark({ block: { type: 'image', src, ...(alt.trim() ? { alt: alt.trim() } : {}) }, line: at }, at);
      continue;
    }
    const open = OPEN.exec(line);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) fence = open[1];
    const before = index.n;
    const kept = open ? line : dropIndex(line, index);
    if (index.n > before && !index.line) index.line = at;
    push(kept, at);
  }
  // From where the meter ran out the lines go on as written, and the read keeps them as plain text.
  const handed = out.length;
  if (n < lines.length) meter.stop = Math.min(meter.stop, handed);
  const read = readMarkdown([...out.map((o) => o.md), ...lines.slice(n)].join('\n'), meter);
  const back = (k) => (typeof k.line === 'number' ? { ...k, line: k.line <= handed ? out[k.line - 1].at : k.line - handed + n } : k);

  const notices = [];
  const dropped = new Map(); // key -> its first line
  const drop = (key, line) => dropped.has(key) || dropped.set(key, line);
  let part = null;
  const used = new Set(read.blocks.map((x) => x?.id).filter((id) => typeof id === 'string'));
  const SENT = new RegExp(`^${c}(\\d+)${c}$`);
  const ANY = new RegExp(`${c}\\d+${c}`, 'g');
  const markOf = (x) => {
    const only = x?.type === 'paragraph' && Array.isArray(x.content) && x.content.length === 1 ? x.content[0] : null;
    const m = only?.type === 'text' && typeof only.value === 'string' ? SENT.exec(only.value.trim()) : null;
    return m ? marks[Number(m[1])] : null;
  };
  // Attributes on the block they lead: a figure around a captioned image, table or code.
  const apply = ({ attrs: list, line }, block) => {
    const got = {};
    for (const [key, value] of list) {
      if (key === 'i') {
        index.line ||= line;
        index.n++;
      } else if (key === 'class' && value.toLowerCase() === 'part' && block.type === 'heading') part ??= line;
      else if (key === 'id' && value) got.id = value;
      else if (key === 'caption' && FIGURED.has(block.type)) got.caption = value;
      else if (key === 'alt' && block.type === 'image') got.alt = value;
      else if ((key === 'title' || key === 'format') && block.type === 'code') got[key] = value;
      else drop(key, line);
    }
    if (got.alt) block.alt = got.alt;
    if (got.format && !block.lang) block.lang = got.format;
    const caption = got.caption || got.title;
    const outer = caption ? { type: 'figure', caption, child: block } : block;
    if (got.id && !used.has(got.id)) {
      outer.id = got.id;
      used.add(got.id);
    }
    return outer;
  };
  // The work here is one step per block read, and every line those blocks came from was charged above.
  const blocks = [];
  const where = []; // read.blocks index -> its index in blocks
  let pending = null;
  for (const [i, x] of read.blocks.entries()) {
    where[i] = blocks.length;
    const m = markOf(x);
    if (m?.attrs) {
      pending = m;
      continue;
    }
    let block = m ? { ...m.block } : isMap(x) ? { ...x } : x;
    if (pending) block = apply(pending, block);
    pending = null;
    block = sanitizeBlock(block, `/blocks/${blocks.length}`, notices, m?.line);
    if (!m && x?.type === 'paragraph' && Array.isArray(block?.content)) {
      for (const t of block.content) if (t?.type === 'text' && typeof t.value === 'string' && t.value.includes(c)) t.value = t.value.replace(ANY, '');
    }
    blocks.push(block);
  }
  const moved = (k) => {
    const p = typeof k.path === 'string' ? /^\/blocks\/(\d+)(.*)$/s.exec(k.path) : null;
    return p && where[p[1]] !== undefined ? { ...k, path: `/blocks/${where[p[1]]}${p[2]}` } : k;
  };
  if (part) notices.push({ code: MARKUA_PART, path: '/blocks', line: part, fix: 'a part is kept as its level-one heading' });
  if (noTone.size) notices.push({ code: MARKUA_TONE_NONE, path: '/blocks', line: noTone.values().next().value, kinds: [...noTone.keys()], fix: 'question, discussion and exercise blurbs have no tone of their own; they read as info callouts' });
  if (index.n) notices.push({ code: MARKUA_INDEX_DROPPED, path: '/blocks', line: index.line, entries: index.n, fix: 'a doc has no index; index entries are left out' });
  for (const [key, line] of dropped) notices.push({ code: MARKUA_ATTRIBUTE_DROPPED, path: '/blocks', line, key, fix: `the ${key} attribute has no place in a doc` });
  for (const k of read.notices) notices.push(moved(back(k)));
  return { doc: { blocks }, notices };
}
