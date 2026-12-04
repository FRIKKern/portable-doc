// SPDX-License-Identifier: Apache-2.0
// The glossary pass `portable-doc glossary` and the MCP glossary tool share: a glossary doc's terms,
// each term's first use in every other doc, linking those uses, and the jargon nobody defined.
// No file or process access, so the MCP tool runs it on the docs it is sent.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { anchors } from './anchors.js';
import { eachBlock, isHeading, levelOf, markHref } from './block-walk.js';
import { outline } from './doc-anchors.js';
import { NOT_WORDS, isCode } from './lint-terms.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
// A run of word characters in any script; a term matches only with none next to it.
const TOKEN = /[\p{L}\p{N}_]+/gu;
const FIRST_TOKEN = /[\p{L}\p{N}_]+/u;
const ENDS_WORD = /[\p{L}\p{N}_]$/u;
const STARTS_WORD = /^[\p{L}\p{N}_]/u;
// A word as --undefined reads one, and the capitals that make it a candidate: two or more.
const WORDS = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const CAPITALS = /\p{Lu}/gu;
/** --undefined lists a word used in this many docs or more. */
export const MIN_DOCS = 3;

/** An inline list's words: text and code values, through marks and links. */
const inlineText = (v, depth = 0) => {
  if (depth >= MAX_VALUE_DEPTH) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map((x) => inlineText(x, depth + 1)).join('');
  if (!isMap(v)) return '';
  if (typeof v.value === 'string') return v.value;
  if (typeof v.text === 'string') return v.text;
  return inlineText(v.children ?? v.content ?? [], depth + 1);
};
const blockText = (b) => (typeof b.text === 'string' ? b.text : inlineText(b.content ?? []));
/** The aliases an "Also: a, b" line gives, or null when `text` has no such line. */
const alsoOf = (text) => {
  const line = text.split('\n').find((l) => /^\s*also:/i.test(l));
  return line === undefined ? null : line.replace(/^\s*also:/i, '').split(/[,;]/).map((s) => s.trim()).filter(Boolean);
};
const cellsOf = (row) => (Array.isArray(row) ? row : isMap(row) && Array.isArray(row.cells) ? row.cells : []);

/**
 * The terms `doc`, a glossary, defines, in its order: [{ term, aliases, anchor }]. A term is a level-2
 * heading's text, its anchor as anchors.js gives it, aliases from an "Also:" line in the blocks under it;
 * or the first cell of a table's body row, aliases from an "Also:" line in another of its cells, its
 * anchor the table's id or the heading above it (null for neither). A word a term already holds is skipped.
 */
export function glossaryTerms(doc) {
  const blocks = blocksOf(doc);
  const heads = outline(blocks);
  const names = anchors(heads);
  const anchorAt = new Map(heads.map((h, i) => [h.path, names[i]]));
  const textAt = new Map(heads.map((h) => [h.path, h.text]));
  const out = [];
  const taken = new Set();
  const add = (term, aliases, anchor) => {
    const words = [term, ...aliases].filter((w) => !taken.has(w.toLowerCase()));
    if (!words.length || words[0] !== term) return null;
    for (const w of words) taken.add(w.toLowerCase());
    const entry = { term, aliases: words.slice(1), anchor };
    out.push(entry);
    return entry;
  };
  let open = null; // the heading term an "Also:" line below it still adds to
  let above = null; // the anchor of the last heading passed
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) {
      above = anchorAt.get(path) ?? null;
      const text = textAt.get(path) ?? '';
      open = levelOf(b) === 2 && text !== '' ? add(text, [], above) : null;
    } else if (b.type === 'table') {
      const rows = Array.isArray(b.rows) ? (b.header === true ? b.rows.slice(1) : b.rows) : [];
      for (const row of rows) {
        const [first, ...rest] = cellsOf(row);
        const term = inlineText(first ?? '').trim();
        const also = rest.map((c) => alsoOf(inlineText(c))).find(Boolean) ?? [];
        if (term !== '') add(term, also, typeof b.id === 'string' && b.id !== '' ? b.id : above);
      }
    } else if (open) {
      const also = alsoOf(blockText(b));
      if (also) {
        for (const w of also.filter((a) => !taken.has(a.toLowerCase()))) open.aliases.push(w), taken.add(w.toLowerCase());
        open = null;
      }
    }
  });
  return out;
}

const linkHref = (n) => {
  const href = (isMap(n.attrs) ? n.attrs.href : undefined) ?? n.href;
  return typeof href === 'string' ? href : '';
};

/** Each text run under `blocks` a reader sees as prose: { leaf, list, path, href }, href its link's address or null; headings, code and maths left out. */
function textRuns(blocks) {
  const nested = new Set();
  eachBlock(blocks, (b) => nested.add(b));
  const out = [];
  let left = null;
  eachBlock(blocks, (block, path) => {
    if (left !== null && path.startsWith(`${left}/`)) return;
    left = NOT_WORDS.includes(block.type) || isHeading(block) ? path : null;
    if (left !== null) return;
    const walk = (v, list, depth, href) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) return v.forEach((x) => !nested.has(x) && walk(x, v, depth + 1, href));
      if (!isMap(v) || isCode(v)) return;
      if (v.type === 'text' && typeof v.value === 'string') {
        if (list) out.push({ leaf: v, list, path, href: markHref(v) ?? href });
        return;
      }
      const inside = v.type === 'link' && v !== block ? linkHref(v) : href;
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && typeof x === 'object' && !nested.has(x)) walk(x, null, depth + 1, inside);
    };
    walk(block, null, 0, null);
  });
  return out;
}

/** `leaf` split so each of `hits` ({ start, end, href }, in order) is a text leaf of its own with a link mark; marks kept, its id on the first piece. */
function split(leaf, hits) {
  const { value, marks, ...own } = leaf;
  const { id: _, ...rest } = own;
  const piece = (text, href) => ({ ...(pieces.length ? rest : own), value: text, ...(marks || href ? { marks: [...(marks ?? []), ...(href ? [{ type: 'link', href }] : [])] } : {}) });
  const pieces = [];
  let at = 0;
  for (const { start, end, href } of hits) {
    if (start > at) pieces.push(piece(value.slice(at, start)));
    pieces.push(piece(value.slice(start, end), href));
    at = end;
  }
  if (at < value.length) pieces.push(piece(value.slice(at)));
  return pieces;
}

/** `terms` by the first word of each term and alias, lowercased: Map word → [{ lower, offset, term }], longest first. */
function indexTerms(terms) {
  const index = new Map();
  for (const t of terms) {
    for (const w of [t.term, ...t.aliases]) {
      const lower = w.toLowerCase();
      const m = FIRST_TOKEN.exec(lower);
      if (!m) continue;
      const list = index.get(m[0]) ?? [];
      index.set(m[0], list);
      list.push({ lower, offset: m.index, term: t });
    }
  }
  for (const list of index.values()) list.sort((a, b) => b.lower.length - a.lower.length);
  return index;
}

/** Each use of a term of `index` in `value`, left to right and not overlapping, the longest at each place: [{ start, end, term }]. */
function uses(value, index) {
  const out = [];
  let from = 0;
  for (const m of value.matchAll(TOKEN)) {
    const list = index.get(m[0].toLowerCase());
    if (!list) continue;
    for (const c of list) {
      const start = m.index - c.offset;
      const end = start + c.lower.length;
      if (start < from || end > value.length || value.slice(start, end).toLowerCase() !== c.lower) continue;
      if (ENDS_WORD.test(value.slice(Math.max(0, start - 2), start)) || STARTS_WORD.test(value.slice(end, end + 2))) continue;
      out.push({ start, end, term: c.term });
      from = end;
      break;
    }
  }
  return out;
}

/**
 * The glossary report on `docs` ([{ file, doc }], the glossary doc left out) against `terms` (glossaryTerms'):
 * { links: [{ file, path, term, anchor, href }], unused: [term], undefined: [{ word, docs }] }. links is each
 * term's first use in each doc, in text runs (whole words, any case, the longest term first; a use already
 * linked to its definition counts as the first and is not listed, one in another link is skipped), href what
 * `hrefOf(file, anchor)` gives; unused the terms no doc uses; undefined the words with two or more capitals
 * used in MIN_DOCS docs or more that no term or alias names, in the most docs first. With `link`, each first
 * use becomes a link to `href` in its doc, in place, and `changed` lists the files changed.
 */
export function glossaryReport(docs, terms, { hrefOf, link = false } = {}) {
  const named = new Set(terms.flatMap((t) => [t.term, ...t.aliases].map((w) => w.toLowerCase())));
  const index = indexTerms(terms);
  const links = [];
  const used = new Set();
  const changed = [];
  const spread = new Map(); // a candidate word → the number of docs using it
  for (const { file, doc } of docs) {
    const runs = textRuns(blocksOf(doc));
    const seen = new Set();
    const edits = new Map(); // an inline list → Map text leaf → hits
    const capitals = new Set();
    for (const { leaf, list, path, href: linked } of runs) {
      for (const [w] of leaf.value.matchAll(WORDS)) if ((w.match(CAPITALS) ?? []).length >= 2 && !named.has(w.toLowerCase())) capitals.add(w);
      for (const { start, end, term: t } of uses(leaf.value, index)) {
        if (seen.has(t)) continue;
        // A use inside a link is left alone; one already linked to its definition is the first use, so a second --link adds none.
        if (linked !== null) {
          if (linked === hrefOf(file, t.anchor)) seen.add(t), used.add(t);
          continue;
        }
        seen.add(t);
        used.add(t);
        const href = hrefOf(file, t.anchor);
        links.push({ file, path, term: t.term, anchor: t.anchor, href });
        const leaves = edits.get(list) ?? new Map();
        edits.set(list, leaves);
        leaves.set(leaf, [...(leaves.get(leaf) ?? []), { start, end, href }]);
      }
    }
    for (const w of capitals) spread.set(w, (spread.get(w) ?? 0) + 1);
    if (!link || !edits.size) continue;
    for (const [list, leaves] of edits) {
      const was = list.slice();
      list.length = 0;
      for (const x of was) for (const piece of leaves.has(x) ? split(x, leaves.get(x)) : [x]) list.push(piece);
    }
    changed.push(file);
  }
  const undefinedWords = [...spread].filter(([, n]) => n >= MIN_DOCS).map(([word, n]) => ({ word, docs: n }));
  undefinedWords.sort((a, b) => b.docs - a.docs || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
  return { links, unused: terms.filter((t) => !used.has(t)).map((t) => t.term), undefined: undefinedWords, changed };
}
