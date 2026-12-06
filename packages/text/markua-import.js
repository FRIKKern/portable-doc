// SPDX-License-Identifier: Apache-2.0
// fromMarkua: a Markua manuscript (Leanpub's book markup) as a doc. Markua is Markdown plus its own
// lines, so one pass over the lines turns those into Markdown or a placeholder paragraph and the
// Markdown import reads the rest; a pass over the top-level blocks then puts the placeholders' work in:
//   A> B> W> T> E> I> Q> D> X>   a run of one kind's lines is one callout: A (aside) and I info, W warning,
//                                T tip (success), E error (danger), B blurb neutral; Q, D and X have no
//                                tone: neutral, titled Question, Discussion or Exercise, one notice each kind
//   {caption: "x", alt: "y"}     an attribute line: put on the next block. caption makes an image, table or
//                                code a figure, alt is an image's, title a code block's file name, format its
//                                language, id the block's id; class: part on a level 1 heading keeps it, with
//                                one notice; any other key one notice per key
//   {pagebreak}                  a divider
//   ![alt](resources/x.png)      an image, only by a relative path inside the book's folder (safeImageUrl)
//   {i: "x"}                     an index entry: dropped, one notice
// Footnotes ([^n]), headings, tables and code are the Markdown import's. Every line and block is charged
// on the import's one work meter (import-work.js); where it runs out the rest of the source is one plain
// paragraph with the budget notice. Nothing is fetched and no file is read.

import { readMarkdown } from './heading-attrs.js';
import { COLON_CLOSE, COLON_OPEN } from './admonition-import.js';
import { meterFor } from './import-work.js';
import { codeSpans } from './liquid-import.js';
import { barePath, safeImageUrl } from './util.js';

export const MARKUA_PART = 'markua_part_heading';
export const MARKUA_NO_TONE = 'markua_blurb_no_tone';
export const MARKUA_ATTRIBUTE_DROPPED = 'markua_attribute_dropped';
export const MARKUA_INDEX_DROPPED = 'markua_index_dropped';
export const MARKUA_IMAGE_DROPPED = 'markua_image_dropped';

// Each blurb letter: its tone and, for a kind with no tone, its title.
const BLURBS = { A: ['info'], I: ['info'], W: ['warning'], T: ['success'], E: ['danger'], B: ['neutral'], Q: ['neutral', 'Question'], D: ['neutral', 'Discussion'], X: ['neutral', 'Exercise'] };
const BLURB = /^([ABWTEIQDX])>(?: (.*))?$/;
// Braces may stand inside a quoted value: {caption: "a {b}"}.
const ATTR_LINE = /^\{((?:"(?:[^"\\\n]|\\.)*"|'[^'\n]*'|[^{}"'\n])*)\}[ \t]*$/;
const IMAGE = /^!\[([^[\]\n]*)\]\(([^()\s]+)\)[ \t]*$/;
const INDEX = /\{i:[ \t]*(?:"[^"\n]*"|[^{}"\n]*)\}/g;
const OPEN = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const CLOSE = /^[ \t]*(`{3,}|~{3,})[ \t]*$/;
const KEYS_ON = { caption: ['image', 'table', 'code'], alt: ['image'], title: ['code'], format: ['code'] };

// Charge `n` only when it fits, so the text before where the meter ran out is still read.
const charge = (meter, n) => meter.spent + n <= meter.limits.budget && meter.spend(n);
const unescape = (s) => s.replace(/\\([!-/:-@[-`{-~])/g, '$1');
// Inside a relative path no `..` part climbs out of the book's folder.
const relative = (src) => (barePath(src) || src.startsWith('./')) && !/(?:^|[/\\])\.\.(?:[/\\]|$)/.test(src) && safeImageUrl(src) === src;

/** An attribute line's inside as [key, value] pairs (a bare word's value is true), or null when it is none. One pass. */
function attrsOf(inner) {
  const pairs = [];
  let part = '';
  let quote = '';
  for (let i = 0; i <= inner.length; i++) {
    const c = inner[i];
    if (quote && c !== undefined) {
      if (c === '\\' && i + 1 < inner.length) part += inner[++i];
      else if (c === quote) quote = '';
      else part += c;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === ',' || c === undefined) {
      const m = /^[ \t]*([A-Za-z][\w-]*)[ \t]*(?::([\s\S]*))?$/.exec(part);
      if (!m) return null;
      pairs.push([m[1].toLowerCase(), m[2] === undefined ? true : m[2].trim()]);
      part = '';
    } else part += c;
  }
  return quote ? null : pairs;
}

/** A Markua manuscript's text as { doc, notices }, by the rules above. `limits` as readMarkdown's. Never throws. */
export function fromMarkua(text, limits) {
  const meter = meterFor(limits);
  const src = typeof text === 'string' ? text : '';
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  charge(meter, lines.length);
  // A placeholder no line of the text holds: longer than its longest run of q.
  let run = 0;
  for (const m of src.matchAll(/q+/g)) {
    meter.spend(1);
    run = Math.max(run, m[0].length);
  }
  const tag = `Mkattr${'q'.repeat(run + 1)}Z`;
  const out = []; // { md, at }: a Markdown line and its source line (from 1)
  const marks = []; // a placeholder's work: { attrs } or { image }, and its line
  const notices = [];
  const toneless = new Set();
  let index = 0;
  let fence = null;
  let colons = 0;
  let blurb = null;
  const put = (md, at) => out.push({ md, at });
  const mark = (work, at) => {
    marks.push({ ...work, line: at, raw: lines[at - 1] });
    put('', at);
    put(`${tag}${marks.length - 1}`, at);
    put('', at);
  };
  const noIndex = (line) => {
    if (!line.includes('{i:')) return line;
    const spans = codeSpans(line);
    return line.replace(INDEX, (entry, at) => (spans.some(([s, e]) => at >= s && at < e) ? entry : (index++, '')));
  };
  let n = 0;
  for (; n < lines.length; n++) {
    const line = lines[n];
    const at = n + 1;
    if (!charge(meter, line.length + tag.length + 2)) break;
    if (fence) {
      const c = CLOSE.exec(line);
      if (c && c[1][0] === fence.char && c[1].length >= fence.len) fence = null;
      put(line, at);
      continue;
    }
    const b = BLURB.exec(line);
    if (b) {
      if (blurb !== b[1]) {
        if (blurb) put('', at);
        const [tone, title] = BLURBS[b[1]];
        put(`> [!${tone}]`, at);
        if (title) {
          put(`> **${title}**`, at);
          put('>', at);
          if (!toneless.has(b[1])) notices.push({ code: MARKUA_NO_TONE, path: '/blocks', line: at, kind: title.toLowerCase(), fix: `a ${title.toLowerCase()} blurb has no tone: it is a neutral callout titled ${title}` });
          toneless.add(b[1]);
        }
        blurb = b[1];
      }
      put(`> ${noIndex(b[2] ?? '')}`, at);
      continue;
    }
    if (blurb) {
      blurb = null;
      put('', at);
    }
    const open = OPEN.exec(line);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = { char: open[1][0], len: open[1].length };
      put(line, at);
      continue;
    }
    if (COLON_OPEN.test(line)) colons++;
    else if (colons && COLON_CLOSE.test(line)) colons--;
    const a = !colons && ATTR_LINE.exec(line);
    const attrs = a && attrsOf(a[1]);
    if (attrs?.every(([key]) => key === 'i')) {
      index += attrs.length;
      put('', at);
    } else if (attrs?.length === 1 && attrs[0][0] === 'pagebreak' && attrs[0][1] === true) {
      put('', at);
      put('* * *', at);
      put('', at);
    } else if (attrs) mark({ attrs }, at);
    else if (!colons && IMAGE.test(line)) {
      const [, alt, address] = IMAGE.exec(line);
      mark({ image: { alt: unescape(alt), src: unescape(address) } }, at);
    } else put(noIndex(line), at);
  }
  // From where the meter ran out the lines go on as written, and the read keeps them as plain text.
  const handed = out.length;
  if (n < lines.length) meter.stop = Math.min(meter.stop, handed);
  const read = readMarkdown([...out.map((o) => o.md), ...lines.slice(n)].join('\n'), meter);
  const back = (line) => (line <= handed ? out[line - 1].at : line - handed + n);
  const blocks = read.blocks;
  const kept = [];
  for (const k of read.notices) {
    const notice = typeof k.line === 'number' ? { ...k, line: back(k.line) } : k;
    // The plain paragraph the budget cut to is the source's own lines, not the placeholders.
    const cut = notice.rule === 'budget' && /^\/blocks\/(\d+)$/.exec(notice.path ?? '');
    if (cut && blocks[cut[1]]?.type === 'paragraph') blocks[cut[1]] = { type: 'paragraph', content: [{ type: 'text', value: lines.slice(notice.line - 1).join(' ').replace(/\s+/g, ' ').trim() }] };
    kept.push(notice);
  }
  const placed = place(blocks, marks, tag, meter, notices);
  // A Markdown notice's block path, counted again without the placeholders.
  for (const k of kept) notices.push(typeof k.path === 'string' ? { ...k, path: k.path.replace(/^\/blocks\/(\d+)/, (p, i) => `/blocks/${placed.at[i] ?? i}`) } : k);
  if (index) notices.push({ code: MARKUA_INDEX_DROPPED, path: '/blocks', line: 1, entries: index, fix: 'a book index entry has no place in a doc' });
  return { doc: { blocks: placed.blocks }, notices };
}

// The top-level blocks with each placeholder's work put in (an image made, attributes put on the next
// block), and `at`: each block's index among them.
function place(blocks, marks, tag, meter, notices) {
  if (!marks.length) return { blocks, at: [] };
  const ids = new Set();
  const stack = [blocks];
  while (stack.length) {
    meter.spend(1);
    const v = stack.pop();
    if (v && typeof v === 'object') {
      if (typeof v.type === 'string' && typeof v.id === 'string') ids.add(v.id);
      for (const x of Object.values(v)) if (x && typeof x === 'object') stack.push(x);
    }
  }
  const dropped = new Set();
  const drop = (key, line) => {
    if (!dropped.has(key)) notices.push({ code: MARKUA_ATTRIBUTE_DROPPED, path: '/blocks', line, key, fix: `Markua's ${key} attribute has no place in a doc` });
    dropped.add(key);
  };
  const out = [];
  const at = [];
  let pending = null; // { attrs: Map, line }
  for (const block of blocks) {
    meter.spend(1);
    at.push(out.length);
    const value = block.type === 'paragraph' && block.content?.length === 1 ? block.content[0].value : null;
    const work = typeof value === 'string' && value.startsWith(tag) && /^\d+$/.test(value.slice(tag.length)) ? marks[Number(value.slice(tag.length))] : null;
    let next = block;
    // A plain paragraph the budget cut to, read before its source was put back, shows each placeholder's line.
    if (!work && typeof value === 'string' && value.includes(tag)) {
      next = { ...block, content: [{ type: 'text', value: value.split(tag).map((part, i) => (i ? part.replace(/^\d+/, (k) => marks[k]?.raw ?? '') : part)).join('') }] };
    }
    if (work?.attrs) {
      pending ??= { attrs: new Map(), line: work.line };
      for (const [key, v] of work.attrs) pending.attrs.set(key, v);
      continue;
    }
    if (work?.image) {
      const { src, alt } = work.image;
      if (!relative(src)) {
        notices.push({ code: MARKUA_IMAGE_DROPPED, path: `/blocks/${out.length}`, line: work.line, fix: 'only an image by a relative path inside the book folder is kept' });
        next = alt ? { type: 'paragraph', content: [{ type: 'text', value: alt }] } : null;
      } else next = { type: 'image', src, ...(alt ? { alt } : {}) };
    }
    if (pending && next) next = apply(next, pending, ids, drop, notices, out.length);
    pending = null;
    if (next) out.push(next);
  }
  for (const key of pending?.attrs.keys() ?? []) drop(key, pending.line);
  return { blocks: out, at };
}

// A block with its attribute line's keys put on it.
function apply(block, { attrs, line }, ids, drop, notices, at) {
  const b = { ...block };
  let caption = null;
  for (const [key, value] of attrs) {
    const text = typeof value === 'string' ? value : '';
    if (key === 'id' && text && !ids.has(text)) continue;
    if (key === 'class' && text.toLowerCase() === 'part' && b.type === 'heading' && b.level === 1) {
      notices.push({ code: MARKUA_PART, path: `/blocks/${at}`, line, fix: 'a part of the book is kept as a level 1 heading' });
    } else if (KEYS_ON[key]?.includes(b.type) && text) {
      if (key === 'caption') caption = text;
      else if (key === 'alt') b.alt = text;
      else if (key === 'title') b.filename = text;
      else b.lang = text;
    } else drop(key, line);
  }
  const out = caption === null ? b : { type: 'figure', caption, child: b };
  const id = attrs.get('id');
  if (typeof id === 'string' && id && !ids.has(id)) {
    out.id = id;
    ids.add(id);
  }
  return out;
}
