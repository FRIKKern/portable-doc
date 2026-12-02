// SPDX-License-Identifier: Apache-2.0
// toChunks: a PortableDoc document cut into sections for a search or embedding index, one object
// per section with its heading path, anchor, plain text, word count and addresses. A section is a
// heading among the doc's blocks, as the section tool finds them (section.js), and the blocks after
// it up to the next heading of any level, so no words are indexed twice: a deeper heading starts
// its own chunk, and `path` says where it sits. The text before the first heading is one chunk with an
// empty path. A section over `maxWords` is split between blocks into parts. Nothing is fetched or read.

import { inlineText } from './inline.js';
import { body } from './blocks-prose.js';
import { toPlainText } from './index.js';
import { ADDRESS_KEYS, isMap } from './util.js';
import { slug } from './heading-anchors.js';

const DEFAULT_MAX_WORDS = 400;
const MAX_MAX_WORDS = 100000;

const isHeading = (b) => isMap(b) && typeof b.type === 'string' && /^(heading|h[1-6])$/.test(b.type);

/** h1..h6 by name, else a whole number or digit string 1 to 6, else 2, as section.js reads it. */
function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type);
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

/** Words as the CLI's words and stats count them: whitespace-split runs holding a letter or digit. */
const wordCount = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/**
 * Each heading's anchor as render --heading-ids writes it (packages/cli/anchors.js): its own
 * non-blank id, else a slug of its text, else `section`; `-2`, `-3` for repeats. A repeated base
 * resumes at the suffix it last took, so many headings of one text cost one step each.
 */
function anchorsOf(headings) {
  const seen = new Set();
  const next = new Map();
  return headings.map(({ id, text }) => {
    const base = (typeof id === 'string' ? id.trim() : '') || slug(text) || 'section';
    let out = base;
    if (seen.has(out)) {
      let n = next.get(base) ?? 2;
      for (out = `${base}-${n}`; seen.has(out); out = `${base}-${++n}`);
      next.set(base, n + 1);
    }
    seen.add(out);
    return out;
  });
}

/** Every address under `blocks` (href, src, poster and url), trimmed, each once, in order; a loop, not recursion, so any depth is safe. */
function addressesOf(blocks) {
  const out = new Set();
  const stack = [blocks];
  while (stack.length) {
    const x = stack.pop();
    if (Array.isArray(x)) for (let i = x.length - 1; i >= 0; i--) stack.push(x[i]);
    else if (isMap(x)) {
      const keys = Object.keys(x);
      for (let i = keys.length - 1; i >= 0; i--) {
        const v = x[keys[i]];
        if (typeof v === 'string') {
          if (ADDRESS_KEYS.includes(keys[i]) && v.trim() !== '') out.add(v.trim());
        } else if (v && typeof v === 'object') stack.push(v);
      }
    }
  }
  return [...out];
}

/** `maxWords`: absent (400), else a whole number from 1 to 100000, else a TypeError. */
function maxWordsOf(options) {
  const v = isMap(options) ? options.maxWords : undefined;
  if (v === undefined) return DEFAULT_MAX_WORDS;
  if (!Number.isInteger(v) || v < 1 || v > MAX_MAX_WORDS) throw new TypeError(`toChunks: maxWords must be a whole number from 1 to ${MAX_MAX_WORDS}`);
  return v;
}

/** `blocks` split between blocks into runs of at most `max` words; a block over `max` is a run of its own. */
function partsOf(blocks, max) {
  const parts = [];
  let run = [];
  let words = 0;
  for (const b of blocks) {
    const n = wordCount(toPlainText([b]));
    if (run.length && words + n > max) {
      parts.push(run);
      run = [];
      words = 0;
    }
    run.push(b);
    words += n;
  }
  if (run.length) parts.push(run);
  return parts;
}

/**
 * The doc as chunks for a search or embedding index: `{ path, anchor, level, text, words, links }`
 * for each section, with `part` and `of` when a section over `maxWords` (400 unless given) is
 * split between blocks. `path` is the heading texts from the top, `anchor` the heading's anchor
 * as render --heading-ids writes it, `text` the section's plain text as toPlainText writes it
 * (code kept), `words` its word count and `links` its addresses. The text before the first
 * heading is a chunk with path [], anchor null and level 0. [] for a doc with no blocks.
 */
export function toChunks(doc, options) {
  const max = maxWordsOf(options);
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const sections = [];
  let open = { heading: null, blocks: [] };
  for (const b of blocks) {
    if (isHeading(b)) {
      if (open.heading || open.blocks.length) sections.push(open);
      open = { heading: b, blocks: [b] };
    } else open.blocks.push(b);
  }
  if (open.heading || open.blocks.length) sections.push(open);
  const headings = sections.filter((s) => s.heading).map((s) => ({ id: s.heading.id, text: inlineText(body(s.heading)) }));
  const anchors = anchorsOf(headings);
  const out = [];
  const stack = [];
  let h = 0;
  for (const s of sections) {
    let head = { path: [], anchor: null, level: 0 };
    if (s.heading) {
      const level = levelOf(s.heading);
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      stack.push({ level, text: headings[h].text.trim() });
      head = { path: stack.map((x) => x.text), anchor: anchors[h], level };
      h++;
    }
    const parts = partsOf(s.blocks, max);
    parts.forEach((run, i) => {
      const text = toPlainText(run);
      const chunk = { ...head, path: [...head.path], text, words: wordCount(text), links: addressesOf(run) };
      if (parts.length > 1) Object.assign(chunk, { part: i + 1, of: parts.length });
      out.push(chunk);
    });
  }
  return out;
}

