// SPDX-License-Identifier: Apache-2.0
// render --numbered and the MCP render tool's numbered: section numbers before each heading, as outline --numbered counts them.

import { anchors } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { outline } from './doc-anchors.js';
import { numbers } from './section-numbers.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const str = (v) => (typeof v === 'string' ? v : '');
// A heading inside one of these is part of it, not a section of the doc, so it gets no number.
const HOLDERS = new Set(['callout', 'table']);
// LaTeX's own sectioning command for each heading level, as toLatex writes them.
const LATEX = ['section', 'subsection', 'subsubsection'];
// In HTML a number is written between these two marks, then made a span (private-use code points, never in a doc's words).
const OPEN = String.fromCharCode(0xe000);
const CLOSE = String.fromCharCode(0xe001);
const MARKED = new RegExp(`${OPEN}([0-9.]+)${CLOSE}`, 'g');

/** Formats that number headings with their own counters, so the doc is left as it is. */
export const ENGINE_NUMBERED = new Set(['latex', 'typst']);

// A JSON pointer's keys, unescaped.
const keysOf = (pointer) => pointer.split('/').slice(1).map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'));
const put = (into, key, value) => Object.defineProperty(into, key, { value, enumerable: true, writable: true, configurable: true });

/**
 * Each heading the doc numbers, outside callouts and tables: { path, anchor, number }, numbered from level `from`
 * (else the top level among them), and that level. Anchors are counted over every heading, as render --heading-ids gives them.
 */
export function sectionNumbers(doc, from) {
  const all = outline(blocksOf(doc));
  const ids = anchors(all);
  const holder = new Set();
  eachBlock(blocksOf(doc), (b, path) => {
    if (HOLDERS.has(b.type)) holder.add(path);
  });
  // Under a holder when one of the pointers it starts with is a holder's.
  const inside = (path) => {
    for (let at = path.lastIndexOf('/'); at > 0; at = path.lastIndexOf('/', at - 1)) if (holder.has(path.slice(0, at))) return true;
    return false;
  };
  const kept = [];
  all.forEach((h, i) => {
    if (!inside(h.path)) kept.push({ ...h, anchor: ids[i] });
  });
  const top = from ?? kept.reduce((min, h) => Math.min(min, h.level), Infinity);
  const nums = numbers(kept, top);
  return { top, headings: kept.map((h, i) => ({ path: h.path, anchor: h.anchor, number: nums[i] })).filter((h) => h.number !== null) };
}

/**
 * `doc` with each section number written before its heading's words, and before each toc block item linking to it
 * (that block's own numbered turned off, so the numbers are these). A heading with no id keeps its anchor as its id,
 * so #links still land. Only the copies on the way to a changed block are new; `doc` is not changed.
 */
function numberedDoc(doc, headings, mark) {
  const label = (n) => (mark ? `${OPEN}${n}${CLOSE} ` : `${n} `);
  const blockIds = new Set();
  eachBlock(blocksOf(doc), (b) => {
    if (typeof b.id === 'string') blockIds.add(b.id.trim());
  });
  const top = Array.isArray(doc) ? { blocks: doc } : { ...doc };
  const copies = new Set([top]);
  const own = (pointer) => {
    let node = top;
    for (const key of keysOf(pointer)) {
      let next = node[key];
      if (!copies.has(next)) {
        next = Array.isArray(next) ? next.slice() : { ...next };
        copies.add(next);
        put(node, key, next);
      }
      node = next;
    }
    return node;
  };
  const byAnchor = new Map(headings.map((h) => [h.anchor, h.number]));
  for (const h of headings) {
    const b = own(h.path);
    const content = Array.isArray(b.content) && b.content.length ? b.content : null;
    if (content === null && str(b.text).trim() === '') continue;
    if (content) b.content = [{ type: 'text', value: label(h.number) }, ...content];
    else b.text = `${label(h.number)}${b.text}`;
    if (str(b.id).trim() === '' && !blockIds.has(h.anchor)) b.id = h.anchor;
  }
  const tocs = [];
  eachBlock(blocksOf(doc), (b, path) => {
    if (b.type === 'toc' && Array.isArray(b.items) && b.items.some((it) => isMap(it) && byAnchor.has(str(it.anchor)))) tocs.push(path);
  });
  for (const path of tocs) {
    const b = own(path);
    b.items = b.items.map((it) => (isMap(it) && byAnchor.has(str(it.anchor)) && str(it.text) !== '' ? { ...it, text: `${label(byAnchor.get(it.anchor))}${it.text}` } : it));
    if (b.numbered === true) b.numbered = false;
  }
  return Array.isArray(doc) ? top.blocks : top;
}

// LaTeX: its \section counters already number; a doc whose top level is 2 or 3 drops the 0. LaTeX puts before it.
function latexNumbers(out, top) {
  const name = LATEX[top - 1];
  if (top < 2 || name === undefined || out === '') return out;
  const line = `\\renewcommand{\\the${name}}{\\arabic{${name}}}\n`;
  const begin = '\\begin{document}\n';
  return out.includes(begin) ? out.replace(begin, `${begin}${line}`) : `${line}${out}`;
}

// Typst: its own heading numbering, from the doc's top level.
function typstNumbers(out, top) {
  if (out === '' || !Number.isSafeInteger(top)) return out;
  const set = top <= 1 ? '#set heading(numbering: "1.1")' : `#set heading(numbering: (..n) => n.pos().slice(${top - 1}).map(str).join("."))`;
  return `${set}\n${out}`;
}

/**
 * Section numbers for `format`: { doc, after }. Write `doc` (not the one given) with the format's writer, then pass its
 * output through `after`. HTML gets each number as <span class="bp-section-number">; LaTeX and Typst number with
 * their own counters, so their doc is unchanged; every other format gets the number as words before the heading's.
 */
export function numbering(doc, format, from) {
  const { top, headings } = sectionNumbers(doc, from);
  if (ENGINE_NUMBERED.has(format)) return { doc, after: (out) => (format === 'latex' ? latexNumbers(out, top) : typstNumbers(out, top)) };
  if (!headings.length) return { doc, after: (out) => out };
  const html = format === 'html';
  const after = html ? (out) => out.replace(MARKED, '<span class="bp-section-number">$1</span>') : (out) => out;
  return { doc: numberedDoc(doc, headings, html), after };
}
