// SPDX-License-Identifier: Apache-2.0
// toChunks: a doc as JSON lines for a search or embedding index, one line per section. A section
// is a top-level heading and the blocks after it up to the next heading of the same or a higher
// level, as the section tool cuts it (section.js), so an h2's line holds its h3's blocks too and
// the h3 has a line of its own. The text before the first heading is one line with an empty path.
// Every string is written by JSON.stringify, so no word of the doc can end a line or a field.
// Nothing is fetched and no file is read.

import { toPlainText } from './index.js';
import { isHeading, levelOf } from './section.js';
import { slug } from './heading-anchors.js';
import { ADDRESS_KEYS, isMap } from './util.js';

const MAX_WORDS = 100000;

/** Words as the CLI's stats count them: whitespace-split runs holding a letter or a digit. */
const wordCount = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** Each map under `x` in document order, `x` too; a loop, not recursion, so any depth is safe. */
function eachMap(x, visit) {
  const stack = [x];
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
    else if (isMap(v)) {
      visit(v);
      const values = Object.values(v);
      for (let i = values.length - 1; i >= 0; i--) if (values[i] && typeof values[i] === 'object') stack.push(values[i]);
    }
  }
}

/**
 * Each heading's anchor as render --heading-ids writes it (packages/cli/anchors.js), counted over
 * every heading in the doc, nested ones too, as outline --anchors lists them: its own non-blank id,
 * else a slug of its text, else `section`; -2, -3 for a repeat. A repeated base resumes at the
 * suffix it last took, so many headings of one text cost one step each.
 */
function anchorsOf(blocks, textOf) {
  const seen = new Set();
  const next = new Map();
  const out = new Map();
  eachMap(blocks, (h) => {
    if (!isHeading(h)) return;
    const base = (typeof h.id === 'string' ? h.id.trim() : '') || slug(textOf(h)) || 'section';
    let id = base;
    if (seen.has(id)) {
      let n = next.get(base) ?? 2;
      for (id = `${base}-${n}`; seen.has(id); id = `${base}-${++n}`);
      next.set(base, n + 1);
    }
    seen.add(id);
    if (!out.has(h)) out.set(h, id);
  });
  return out;
}

/** Every address under `blocks` (href, src, poster, url), trimmed, each once, in order. */
function linksOf(blocks) {
  const out = new Set();
  eachMap(blocks, (m) => {
    for (const key of ADDRESS_KEYS) if (typeof m[key] === 'string' && m[key].trim() !== '') out.add(m[key].trim());
  });
  return [...out];
}

/** `maxWords`: absent (400), else a whole number from 1 to 100000, else a TypeError. */
function maxWordsOf(options) {
  const v = isMap(options) ? options.maxWords : undefined;
  if (v === undefined) return 400;
  if (!Number.isInteger(v) || v < 1 || v > MAX_WORDS) throw new TypeError(`toChunks: maxWords must be a whole number from 1 to ${MAX_WORDS}`);
  return v;
}

/**
 * The doc as JSON lines, one object per section: `path` (the heading texts from the top), `anchor`
 * (as render --heading-ids writes it; null before the first heading), `level` (0 there), `text` (the
 * section's plain text as toPlainText writes its blocks, code kept), `words` and `links` (its
 * addresses). A section over `maxWords` (400 unless given) is split between blocks into parts, each
 * with `part` and `of`. '' for a doc with no text.
 */
export function toChunks(doc, options) {
  const max = maxWordsOf(options);
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  // Each block's plain text once: toPlainText joins blocks with a blank line, so a run of them is its texts so joined.
  const texts = blocks.map((b) => toPlainText([b]).replace(/\n$/, ''));
  const counts = texts.map(wordCount);
  const at = new Map(blocks.map((b, i) => [b, i]));
  const anchors = anchorsOf(blocks, (h) => (at.has(h) ? texts[at.get(h)] : toPlainText([h])).trim());
  const sections = [];
  const first = blocks.findIndex(isHeading);
  if (first !== 0) sections.push({ from: 0, to: first === -1 ? blocks.length : first, path: [], anchor: null, level: 0 });
  // The headings still open: each ends at the next heading of the same or a higher level.
  const open = [];
  blocks.forEach((b, i) => {
    if (!isHeading(b)) return;
    const level = levelOf(b);
    while (open.length && open.at(-1).level >= level) open.pop().to = i;
    const s = { from: i, to: blocks.length, path: [...open.map((o) => o.path.at(-1)), texts[i].trim()], anchor: anchors.get(b), level };
    open.push(s);
    sections.push(s);
  });
  const lines = [];
  for (const { from, to, ...head } of sections) {
    // Cut before a block with words that would take the run over max; a block over max is a run alone.
    const parts = [];
    for (let i = from; i < to; i++) {
      const run = parts.at(-1);
      if (run && !(counts[i] > 0 && run.words > 0 && run.words + counts[i] > max)) {
        run.to = i + 1;
        run.words += counts[i];
      } else parts.push({ from: i, to: i + 1, words: counts[i] });
    }
    parts.forEach((p, n) => {
      const text = texts.slice(p.from, p.to).filter((t) => t !== '').join('\n\n');
      const links = linksOf(blocks.slice(p.from, p.to));
      if (text === '' && !links.length) return;
      lines.push(JSON.stringify({ ...head, text, words: p.words, links, ...(parts.length > 1 ? { part: n + 1, of: parts.length } : {}) }));
    });
  }
  return lines.length ? `${lines.join('\n')}\n` : '';
}
