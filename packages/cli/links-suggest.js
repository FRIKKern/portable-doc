// SPDX-License-Identifier: Apache-2.0
// `links --suggest`: where a doc names another doc's title, alias or top two heading levels in plain
// words, a link to suggest, or with --apply to put in. MCP links suggest reads the same list here.

import fs from 'node:fs';
import path from 'node:path';
import { MAX_VALUE_DEPTH, validate } from '@portable-doc/validate';
import { anchors } from './anchors.js';
import { eachBlock, isHeading } from './block-walk.js';
import { outline } from './doc-anchors.js';
import { lossyAt } from './json.js';
import { links } from './link-list.js';
import { NOT_WORDS, isCode } from './lint-terms.js';
import { jsonText, load, readUtf8, writeWords } from './shared.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const WORD = /[\p{L}\p{N}_]+/gu;
// The longest name looked for, in words, so each word of text starts at most this many steps of matching.
const NAME_WORDS = 12;
const TOP_HEADINGS = 2;
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? m.type : undefined);
const linked = (n) => Array.isArray(n.marks) && n.marks.some((m) => markName(m) === 'link');

/** A text's words, lower-cased, with where each sits, and the gaps between them, a run of space read as one. */
function tokens(text) {
  const [words, gaps] = [[], []];
  for (const m of text.matchAll(WORD)) {
    if (words.length) gaps.push(text.slice(words[words.length - 1].end, m.index).replace(/\s+/g, ' '));
    words.push({ word: m[0].toLowerCase(), at: m.index, end: m.index + m[0].length });
  }
  return { words, gaps };
}
const keyOf = ({ words, gaps }) => words.map((w, i) => (i ? `${gaps[i - 1]}\u0000${w.word}` : w.word));
// A name worth a link: two words or more (at most NAME_WORDS), or one capitalised word of 4 letters or more.
const named = (text, { words }) =>
  words.length > 1 ? words.length <= NAME_WORDS : words.length === 1 && /^\p{Lu}/u.test(text.slice(words[0].at)) && (words[0].word.match(/\p{L}/gu) ?? []).length >= 4;

/** Each text leaf outside headings, code, maths and links under `blocks`, in document order: visit(leaf, array, path). */
function leaves(blocks, visit) {
  const nested = new Set();
  eachBlock(blocks, (b) => nested.add(b));
  let left = null;
  eachBlock(blocks, (block, at) => {
    // eachBlock visits a block's nested blocks right after it, so only the last block left out can hold this one.
    if (left !== null && at.startsWith(`${left}/`)) return;
    left = NOT_WORDS.includes(block.type) ? at : null;
    if (left !== null || isHeading(block)) return;
    const walk = (v, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) {
        for (const x of v) {
          if (!isMap(x) || nested.has(x)) continue;
          if (x.type !== 'text' || typeof x.value !== 'string') walk(x, depth + 1);
          else if (!isCode(x) && !linked(x)) visit(x, v, at);
        }
        return;
      }
      if (!isMap(v) || isCode(v) || v.type === 'link' || v.type === 'wikilink') return;
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && typeof x === 'object' && x !== null && !nested.has(x)) walk(x, depth + 1);
    };
    walk(block, 0);
  });
}

/** The address of `to` from the doc at `from`, both '/'-separated: ./api.json, ../ref/api.json. */
function relative(from, to) {
  const [a, b] = [from.split('/').slice(0, -1), to.split('/')].map((p) => p.filter((s) => s !== '' && s !== '.'));
  let k = 0;
  while (k < a.length && k < b.length - 1 && a[k] === b[k]) k++;
  return (a.length > k ? '../'.repeat(a.length - k) : './') + b.slice(k).join('/');
}

/**
 * Each first unlinked mention, per doc, of another doc's title, meta.aliases entry or level 1 or 2 heading, in
 * one pass over each text leaf against one index of every name: { row: { file, path, words, target }, doc,
 * leaf, array, start, end }. `docs` are { name, doc, place? }, place the '/'-separated path links are made
 * from (else name). A name held by more than one other doc, or one of the doc's own headings, is not linked,
 * nor one whose address the doc links to already.
 */
export function mentions(docs) {
  const trie = { next: new Map() };
  const own = docs.map(() => new Set());
  const index = (text, doc, anchor) => {
    const t = tokens(text);
    if (!named(text, t)) return;
    let node = trie;
    for (const key of keyOf(t)) {
      if (!node.next.has(key)) node.next.set(key, { next: new Map() });
      node = node.next.get(key);
    }
    node.name = keyOf(t).join('\u0001');
    // Each doc holding the name once, its title or alias first as those are indexed first; a third doc is enough
    // to know every doc sees more than one other, so a name shared by many docs costs no more to look up.
    const ends = (node.ends ??= new Map());
    if (!ends.has(doc) && ends.size < 3) ends.set(doc, { doc, anchor });
  };
  docs.forEach(({ doc }, i) => {
    const heads = outline(blocksOf(doc));
    const ids = anchors(heads);
    const title = isMap(doc) && typeof doc.title === 'string' ? doc.title : null;
    for (const text of [title, ...heads.map((h) => h.text)]) if (text !== null) own[i].add(keyOf(tokens(text)).join('\u0001'));
    if (title !== null) index(title, i);
    const aliases = isMap(doc) && isMap(doc.meta) && Array.isArray(doc.meta.aliases) ? doc.meta.aliases : [];
    for (const alias of aliases) if (typeof alias === 'string') index(alias, i);
    heads.forEach((h, k) => h.level <= TOP_HEADINGS && index(h.text, i, ids[k]));
  });
  // The one other doc a name points to from doc `i`, its title before a heading; null when none or more than one.
  const pick = (node, i) => {
    if (own[i].has(node.name)) return null;
    const others = [...node.ends.values()].filter((e) => e.doc !== i);
    return others.length === 1 ? others[0] : null;
  };
  const place = (d) => d.place ?? d.name;
  const out = [];
  docs.forEach((d, i) => {
    // An address the doc already links to is not suggested again, so a second --apply adds nothing.
    const seen = new Set(links(blocksOf(d.doc)).map((l) => (/^\.{0,2}\//.test(l.href) ? l.href : `./${l.href}`)));
    leaves(blocksOf(d.doc), (leaf, array, at) => {
      const { words, gaps } = tokens(leaf.value);
      for (let w = 0; w < words.length; ) {
        let [node, j, best] = [trie.next.get(words[w].word), w, null];
        while (node) {
          const end = node.ends && pick(node, i);
          if (end) best = { end, j };
          if (++j >= words.length) break;
          node = node.next.get(`${gaps[j - 1]}\u0000${words[j].word}`);
        }
        if (!best) {
          w++;
          continue;
        }
        const target = relative(place(d), place(docs[best.end.doc])) + (best.end.anchor === undefined ? '' : `#${best.end.anchor}`);
        const [start, end] = [words[w].at, words[best.j].end];
        if (!seen.has(target)) out.push({ row: { file: d.name, path: at, words: leaf.value.slice(start, end), target }, doc: i, leaf, array, start, end });
        seen.add(target);
        w = best.j + 1;
      }
    });
  });
  return out;
}

/** The suggested links of `docs` ({ name, doc } entries): [{ file, path, words, target }], as links --suggest --json prints them. */
export const suggestLinks = (docs) => mentions(docs).map((m) => m.row);

/** Puts in a link mark for each of `found` (one doc's mentions), splitting its text leaf; the leaf's marks are kept, its id stays on the first part. */
export function linkMentions(found) {
  const byLeaf = new Map();
  for (const m of found) (byLeaf.get(m.leaf) ?? byLeaf.set(m.leaf, []).get(m.leaf)).push(m);
  for (const [leaf, list] of byLeaf) {
    const { id, ...rest } = leaf;
    const parts = [];
    const part = (value, mark) => value !== '' && parts.push({ ...(parts.length || id === undefined ? rest : leaf), value, ...(mark ? { marks: [...(leaf.marks ?? []), mark] } : {}) });
    let from = 0;
    for (const m of list.sort((a, b) => a.start - b.start)) {
      part(leaf.value.slice(from, m.start));
      part(leaf.value.slice(m.start, m.end), { type: 'link', href: m.row.target });
      from = m.end;
    }
    part(leaf.value.slice(from));
    const array = list[0].array;
    const after = array.splice(array.indexOf(leaf));
    for (const p of [...parts, ...after.slice(1)]) array.push(p);
  }
}

const line = (r, done) => `${shown(r.file)}: ${done ? 'linked ' : ''}${shown(r.path)}: "${shown(r.words)}" -> ${shown(r.target)}\n`;

/** `links --suggest [--apply] [--json]` over .json files: exit 2 on an unreadable or unwritable file, else 0. */
export async function suggestRun(inputs, io, { json, apply }) {
  const docs = [];
  let failed = false;
  for (const file of inputs.filter((f) => /\.json$/i.test(f))) {
    const input = await load(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ name: input.name, doc: input.doc, place: path.resolve(file).split(path.sep).join('/'), file });
  }
  const found = mentions(docs);
  let shownRows = found.map((m) => m.row);
  if (apply) {
    shownRows = [];
    const byDoc = new Map();
    for (const m of found) (byDoc.get(m.doc) ?? byDoc.set(m.doc, []).get(m.doc)).push(m);
    for (const [i, mine] of byDoc) {
      const d = docs[i];
      const leave = (why) => io.stderr(`${d.name}: ${shown(`links not added, left as it is, as ${why}`)}\n`);
      const lossy = lossyAt(readUtf8(d.file).replace(/^\uFEFF/, ''));
      if (lossy) {
        leave(`a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`);
        continue;
      }
      const valid = validate(d.doc).ok;
      linkMentions(mine);
      if (valid && !validate(d.doc).ok) {
        leave('the doc would no longer validate');
        continue;
      }
      try {
        fs.writeFileSync(d.file, jsonText(d.doc));
      } catch (error) {
        io.stderr(`${d.name}: cannot write: ${writeWords(error)}\n`);
        failed = true;
        continue;
      }
      for (const m of mine) shownRows.push(m.row);
    }
  }
  const lines = shownRows.map((r) => line(r, apply)).join('');
  io.stdout(json ? jsonText(shownRows) : lines || (failed ? '' : 'no unlinked mentions\n'));
  return failed ? 2 : 0;
}
