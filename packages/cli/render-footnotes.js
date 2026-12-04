// SPDX-License-Identifier: Apache-2.0
// render --footnotes end|section|inline and --footnotes-restart, and MCP render's footnotes: where a
// doc's notes go, by rewriting the doc before any writer reads it, so every format places them
// alike. end leaves the doc as it is.

import { isHeading, levelOf } from './block-walk.js';
import { shown } from './words.js';

export const FOOTNOTE_MODES = ['end', 'section', 'inline'];
// Formats whose notes are real footnotes at their markers, placed by the format itself: a note
// in brackets would lose them, so inline falls back to section there, and section leaves them so.
export const REAL_FOOTNOTES = ['latex', 'typst', 'docbook', 'dita', 'rtf', 'asciidoc', 'org', 'rst', 'wikitext', 'odt'];

// A marker as import writes it: [n], n a note's place in the doc's footnote block.
const MARKER = /\[(\d{1,4})\]/g;
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** What is wrong with `mode` and `restart` (flag names as `names` gives them), or null. */
export function footnotesError(mode, restart, names = { mode: '--footnotes', restart: '--footnotes-restart' }) {
  if (mode !== undefined && !FOOTNOTE_MODES.includes(mode)) return `${names.mode} must be end, section or inline, not "${shown(String(mode))}"`;
  if (restart && mode !== 'section') return `${names.restart} is for ${names.mode} section`;
  return null;
}

// Each text node's value, each block's text string and each string table cell in `value`, through
// `edit`, in reading order, in place; code, a block or inline, and footnote blocks are left alone.
function eachText(value, edit, cells = false) {
  if (Array.isArray(value)) {
    value.forEach((v, i) => {
      if (cells && typeof v === 'string') value[i] = edit(v);
      else eachText(v, edit, cells);
    });
    return;
  }
  if (!isMap(value) || value.type === 'code' || value.type === 'footnote') return;
  if (value.type === 'text' && typeof value.value === 'string') return void (value.value = edit(value.value));
  for (const [key, child] of Object.entries(value)) {
    if (key === 'text' && typeof child === 'string') value.text = edit(child);
    else eachText(child, edit, key === 'cells');
  }
}

const label = () => ({ type: 'paragraph', content: [{ type: 'text', value: 'Notes' }] });
const noteList = (start, texts) => ({ type: 'list', ordered: true, start, items: texts });

/**
 * `doc` (a doc or a list of blocks) with its first top-level footnote block's notes placed as
 * `mode` says for `format`: end as it is; section, after each top-level section's last block, the
 * notes its markers name first, under a Notes line as a numbered list, numbering going on from the
 * section before or, with `restart`, from 1 in each; inline, each marker naming a note written as
 * that note's text in brackets. A note no marker names stays at the end. A new doc; `doc` is untouched.
 */
export function placeFootnotes(doc, { mode = 'end', restart = false, format } = {}) {
  if (mode === 'end' || REAL_FOOTNOTES.includes(format)) return doc;
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : null;
  const at = all ? all.findIndex((b) => isMap(b) && b.type === 'footnote' && Array.isArray(b.notes)) : -1;
  if (at === -1) return doc;
  const notes = all[at].notes.map((n) => (isMap(n) && typeof n.text === 'string' ? n.text : ''));
  const named = (n) => n >= 1 && notes[n - 1] !== '';
  const blocks = structuredClone(all.filter((_, i) => i !== at));
  let out = [];
  const placed = new Set();
  if (mode === 'inline') {
    eachText(blocks, (s) => s.replace(MARKER, (m, d) => (named(Number(d)) ? (placed.add(Number(d)), `[${notes[Number(d) - 1]}]`) : m)));
    out = blocks;
    const left = all[at].notes.filter((_, i) => notes[i] !== '' && !placed.has(i + 1));
    if (left.length) out.push({ ...all[at], notes: left });
  } else {
    const heads = blocks.filter((b) => isMap(b) && typeof b.type === 'string' && isHeading(b));
    const top = heads.reduce((min, b) => Math.min(min, levelOf(b)), 6);
    const sections = [];
    for (const b of blocks) {
      if (!sections.length || (isMap(b) && typeof b.type === 'string' && isHeading(b) && levelOf(b) === top)) sections.push([]);
      sections[sections.length - 1].push(b);
    }
    const shared = new Map();
    let next = 1;
    for (const section of sections) {
      const own = restart ? new Map() : shared;
      if (restart) next = 1;
      const listed = [];
      eachText(section, (s) =>
        s.replace(MARKER, (m, d) => {
          const n = Number(d);
          if (!named(n)) return m;
          if (!own.has(n)) {
            own.set(n, next++);
            listed.push(n);
          }
          placed.add(n);
          return `[${own.get(n)}]`;
        }),
      );
      for (const b of section) out.push(b);
      if (listed.length) out.push(label(), noteList(own.get(listed[0]), listed.map((n) => notes[n - 1])));
    }
    const left = notes.map((t, i) => i + 1).filter((n) => named(n) && !placed.has(n));
    if (left.length) out.push(label(), noteList(restart ? 1 : next, left.map((n) => notes[n - 1])));
  }
  return Array.isArray(doc) ? out : { ...doc, blocks: out };
}
