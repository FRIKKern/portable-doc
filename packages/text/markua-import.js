// SPDX-License-Identifier: Apache-2.0
// Markua, the manuscript markup Leanpub publishes books from: Markdown plus its own lines. One pass over
// the lines turns those into Markdown, each line charged on the import's one meter (import-work.js), and
// readMarkdown reads the rest on the same meter:
//   A> B> W> T> E> I> Q> D> X> text    a blurb: a callout of the nearest tone (aside info, blurb neutral,
//                                       warning, tip success, error danger, information info); question,
//                                       discussion and exercise have none: neutral, one notice
//   {caption: "x", alt: "y", title: "a.js", format: js, id: x}
//                                       an attribute line, applied to the next block: an image, table or code
//                                       with a caption a figure, alt the image's, title the code's file name,
//                                       format its language, id the block's (a figure's when captioned)
//   {#x}                                the same as {id: x}
//   {class: part} # Part                a level-one heading all the same, one notice
//   {pagebreak}                         a divider
//   ![alt](resources/x.png)             an image: a path in the manuscript's folder (from / or with a ..
//                                       step it is its words), never read; a web address as safeUrl takes it
//   word{i: "x"}                        an index entry: left out, one notice
// Any other attribute key is left out with one notice per key. Doc text is escaped through esc, so a < in
// it is never HTML. Nothing is fetched and no file is read.

import { readMarkdown } from './heading-attrs.js';
import { meterFor } from './import-work.js';
import { codeSpans } from './liquid-import.js';
import { barePath, safeImageUrl } from './util.js';

/** The notice that a {class: part} heading was kept as a level-one heading. */
export const MARKUA_PART = 'markua_part_heading';
/** The notice that a blurb kind with no tone (question, discussion, exercise) was read as a neutral callout. */
export const MARKUA_BLURB_TONE = 'markua_blurb_no_tone';
/** The notice that index entries ({i: "x"}) were left out. */
export const MARKUA_INDEX = 'markua_index_dropped';
/** The notice that an attribute key Markua names was left out: one per key. */
export const MARKUA_ATTRIBUTE = 'markua_attribute_dropped';

const TONES = { A: 'note', B: 'neutral', W: 'warning', T: 'tip', E: 'error', I: 'info', Q: 'neutral', D: 'neutral', X: 'neutral' };
const NO_TONE = new Set(['Q', 'D', 'X']);
const MAX_KEY_NOTICES = 100;
const BLURB = /^([ABWTEIQDX])>(?:[ \t]?(.*))?$/;
const ATTRS = /^\{(.*)\}[ \t]*$/;
const IMAGE = /^!\[((?:[^\]\\]|\\.)*)\]\(([^()\s]+)\)[ \t]*$/;
const OPEN = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/;
const CLOSE = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/;
const INDEX = /\{i:[ \t]*(?:"(?:[^"\\]|\\.)*"|[^}"]*)\}/g;
const ATTR_KEYS = new Set(['caption', 'alt', 'title', 'format', 'id']);
// One key, its value quoted or bare, and the comma after it (or the end): `{some words}` is no list.
const KEY = /[ \t]*([A-Za-z][\w-]*|#[^\s,{}"]+)[ \t]*(?::[ \t]*(?:"((?:[^"\\]|\\.)*)"|([^,"}]*)))?[ \t]*(?:,|$)/y;

// Charge `n` on the meter only when it fits, so the text before where it ran out is still read.
const charge = (meter, n) => meter.spent + n <= meter.limits.budget && meter.spend(n);
const unescape = (s) => s.replace(/\\(.)/g, '$1');

/** Doc text as Markdown reads it as written: each < outside a code span led by a backslash, so it opens no HTML. */
export function esc(line) {
  if (!line.includes('<')) return line;
  const spans = line.includes('`') ? codeSpans(line) : [];
  let k = 0; // the first span that does not end before this <, the spans being in order
  return line.replace(/</g, (c, at) => {
    while (k < spans.length && spans[k][1] <= at) k++;
    return k < spans.length && spans[k][0] <= at ? c : '\\<';
  });
}

/** An attribute line's inside as [key, value] pairs (a key alone has value ''), or null when it is no list. */
function attrsOf(inside) {
  const pairs = [];
  KEY.lastIndex = 0;
  while (KEY.lastIndex < inside.length) {
    const m = KEY.exec(inside);
    if (!m || m[0] === '') return null;
    if (m[1][0] === '#') pairs.push(['id', m[1].slice(1)]);
    else pairs.push([m[1].toLowerCase(), m[2] !== undefined ? unescape(m[2]) : (m[3] ?? '').trim()]);
  }
  return pairs;
}

// A path beside the manuscript (./ before it or not): no scheme, not from /, and no .. step out of its folder.
const relative = (src) => {
  const path = src.replace(/^(?:\.\/)+/, '');
  return barePath(path) && safeImageUrl(path) === path && !path.split(/[/\\]/).includes('..');
};
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * A Markua manuscript's text as { doc, notices }, by the rules above; `limits` as readMarkdown's. Where the
 * meter runs out, the rest of the text is kept as plain text with the budget notice. Never throws.
 */
export function fromMarkua(text, limits) {
  const meter = meterFor(limits);
  const src = typeof text === 'string' ? text : '';
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  // A tag no line of the text holds: the paragraph that stands for an attribute line or an image.
  let run = 0;
  for (const m of src.matchAll(/markuaattr(x*)/g)) {
    meter.spend(m[0].length);
    run = Math.max(run, m[1].length);
  }
  const tag = `markuaattr${'x'.repeat(run + 1)}`;
  const out = []; // { md, at }: a line handed on and its source line (from 1)
  const marks = []; // what each tag stands for: { attrs, image }
  const notices = [];
  const dropped = new Set();
  const seen = { part: 0, index: 0, tone: 0, kinds: new Set() };
  let pending = null; // the attributes waiting for the next block
  let fence = null;
  let blurb = null;
  const mark = (entry, at) => {
    out.push({ md: '', at }, { md: `${tag}${marks.length}`, at }, { md: '', at });
    marks.push(entry);
  };
  const noIndex = (s, at) => (s.includes('{i:') ? s.replace(INDEX, () => ((seen.index ||= at), '')) : s);
  let n = 0;
  for (; n < lines.length; n++) {
    const line = lines[n];
    const at = n + 1;
    if (!charge(meter, line.length + 2)) break;
    if (fence) {
      const c = CLOSE.exec(line);
      if (c && c[1][0] === fence.char && c[1].length >= fence.len) fence = null;
      out.push({ md: line, at });
      continue;
    }
    const b = BLURB.exec(line);
    if (blurb && b?.[1] !== blurb) {
      out.push({ md: '', at });
      blurb = null;
    }
    const a = ATTRS.exec(line);
    const pairs = a && attrsOf(a[1]);
    if (pairs) {
      for (const [key, value] of pairs) {
        if (key === 'pagebreak') out.push({ md: '', at }, { md: '***', at }, { md: '', at });
        else if (key === 'class' && value.toLowerCase() === 'part') seen.part ||= at;
        else if (key === 'i') seen.index ||= at;
        else if (ATTR_KEYS.has(key)) (pending ??= {})[key] = value;
        else if (!dropped.has(key) && dropped.size < MAX_KEY_NOTICES) {
          dropped.add(key);
          notices.push({ code: MARKUA_ATTRIBUTE, path: '/blocks', line: at, key, fix: 'Markua attributes other than caption, alt, title, format and id have no place in the doc' });
        }
      }
      continue;
    }
    const image = IMAGE.exec(line);
    if (image && relative(image[2])) {
      mark({ attrs: pending, image: { type: 'image', src: image[2], alt: unescape(image[1]) } }, at);
      pending = null;
      continue;
    }
    // An image from / or out of the folder is its words alone; one with a scheme is readMarkdown's (safeUrl).
    if (image && !SCHEME.test(image[2])) {
      out.push({ md: esc(image[1]), at });
      continue;
    }
    if (pending && line.trim() !== '') {
      mark({ attrs: pending }, at);
      pending = null;
    }
    if (b) {
      if (!blurb) {
        blurb = b[1];
        if (NO_TONE.has(blurb)) {
          seen.tone ||= at;
          seen.kinds.add(blurb);
        }
        out.push({ md: '', at }, { md: `> [!${TONES[blurb]}]`, at });
      }
      out.push({ md: `> ${esc(noIndex(b[2] ?? '', at))}`, at });
      continue;
    }
    const open = OPEN.exec(line);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = { char: open[1][0], len: open[1].length };
      out.push({ md: line, at });
      continue;
    }
    out.push({ md: esc(noIndex(line, at)), at });
  }
  // From where the meter ran out the lines go on as written, and the read keeps them as plain text.
  const handed = out.length;
  if (n < lines.length) meter.stop = Math.min(meter.stop, handed);
  const read = readMarkdown([...out.map((o) => o.md), ...lines.slice(n)].join('\n'), meter);
  const back = (k) => (typeof k.line === 'number' ? { ...k, line: k.line <= handed ? out[k.line - 1].at : k.line - handed + n } : k);
  if (seen.part) notices.push({ code: MARKUA_PART, path: '/blocks', line: seen.part, fix: 'a part is read as a level-one heading' });
  if (seen.tone) notices.push({ code: MARKUA_BLURB_TONE, path: '/blocks', line: seen.tone, kinds: [...seen.kinds], fix: 'question, discussion and exercise blurbs have no tone; they are neutral callouts' });
  if (seen.index) notices.push({ code: MARKUA_INDEX, path: '/blocks', line: seen.index, fix: 'index entries have no place in the doc' });
  for (const k of read.notices) notices.push(back(k));
  return { doc: { blocks: place(read.blocks, marks, tag, meter) }, notices };
}

// The blocks with each tag paragraph replaced: an image is its image, attributes go on the next block. A tag
// left in a paragraph the meter cut is taken out of its words. Every block is charged on the meter.
function place(blocks, marks, tag, meter) {
  if (!marks.length) return blocks;
  const own = new RegExp(`[ \\t]*${tag}\\d+`, 'g');
  const taken = new Set(blocks.map((b) => b?.id).filter((id) => typeof id === 'string'));
  const result = [];
  let attrs = null;
  for (const block of blocks) {
    meter.spend(16);
    const words = block?.type === 'paragraph' && block.content?.length === 1 ? block.content[0].value : null;
    const entry = typeof words === 'string' && words.startsWith(tag) ? marks[Number(words.slice(tag.length))] : undefined;
    if (entry && !entry.image) {
      attrs = entry.attrs;
      continue;
    }
    const made = entry ? apply(entry.image, entry.attrs, taken) : apply(scrub(block, own), attrs, taken);
    attrs = null;
    result.push(made);
  }
  return result;
}

// The tag's words out of a paragraph's text nodes.
function scrub(block, own) {
  if (block?.type !== 'paragraph' || !Array.isArray(block.content)) return block;
  return { ...block, content: block.content.map((n) => (n?.type === 'text' && typeof n.value === 'string' ? { ...n, value: n.value.replace(own, '') } : n)) };
}

// A block with its attribute line's values: alt on an image, title and format on code, a caption making an
// image, table or code a figure, and the id on what is made (when no block has it yet).
function apply(block, attrs, taken) {
  if (!attrs) return block;
  let made = { ...block };
  if (made.type === 'image' && attrs.alt) made.alt = attrs.alt;
  if (made.type === 'code' && attrs.title) made.filename = attrs.title;
  if (made.type === 'code' && attrs.format) made.lang = attrs.format;
  if (attrs.caption && ['image', 'table', 'code'].includes(made.type)) made = { type: 'figure', caption: attrs.caption, child: made };
  if (attrs.id && !taken.has(attrs.id) && !Object.hasOwn(made, 'id')) {
    made.id = attrs.id;
    taken.add(attrs.id);
  }
  return made;
}
