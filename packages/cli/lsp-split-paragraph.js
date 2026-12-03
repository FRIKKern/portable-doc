// SPDX-License-Identifier: Apache-2.0
// Quick fixes of `portable-doc lsp` for a paragraph lint finds too long: on long-paragraph, "Split after
// sentence N" at the sentence boundary nearest the middle by words; on long-sentence, "Start a new
// paragraph after this sentence" when more sentences follow it. Sentences are cut as the readability
// module cuts them (sentencesOf). The paragraph's inline nodes are divided at the boundary: a mark or
// link that spans it is carried into both halves, the space at the cut is dropped, the first paragraph
// keeps the block id and the second gets a fresh one. An action is offered only when the doc it gives
// validates; a doc over MAX_DOC_BYTES, or one a rewrite would change a value of, gets none.

import { MAX_VALUE_DEPTH, validate } from '@portable-doc/validate';
import { toPlainText } from '@portable-doc/text';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { wordCount } from './doc-stats.js';
import { lossyAt } from './json.js';
import { sentencesOf } from './readability.js';
import { isRenderable, jsonSafe } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

// Its own sub-kind, so the plain quickfixes on a line stay as they are; still offered for only: ['quickfix'].
const KIND = 'quickfix.split';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// A text leaf's field holding its words: value, else the old name text; null for any other node.
const leafKey = (n) => (isMap(n) && n.type === 'text' ? (typeof n.value === 'string' ? 'value' : typeof n.text === 'string' ? 'text' : null) : null);
const holds = (n) => isMap(n) && leafKey(n) === null && Array.isArray(n.children) && n.children.length > 0;

/** The words of inline `nodes` as one string: text leaves and strings, through mark and link nodes; other nodes add none. */
function flat(nodes, depth = 0) {
  // Past validate's value limit no valid doc goes; such a tree is left alone.
  if (depth >= MAX_VALUE_DEPTH) return null;
  let out = '';
  for (const n of nodes) {
    const piece = typeof n === 'string' ? n : leafKey(n) ? n[leafKey(n)] : holds(n) ? flat(n.children, depth + 1) : '';
    if (piece === null) return null;
    out += piece;
  }
  return out;
}

/**
 * The inline nodes of `nodes` whose words lie in [from, to) of flat(nodes): text cut to the range, a
 * mark or link node kept with its fields around its cut children (dropped when none are left), and a
 * node with no words kept when `wordless(pos)` says its place belongs to this part.
 */
function part(nodes, from, to, wordless) {
  let pos = 0;
  const walk = (list) => {
    const out = [];
    for (const n of list) {
      const key = typeof n === 'string' ? '' : leafKey(n);
      if (key !== null) {
        const words = key === '' ? n : n[key];
        const [a, b] = [Math.max(from, pos) - pos, Math.min(to, pos + words.length) - pos];
        pos += words.length;
        if (a < b) out.push(key === '' ? words.slice(a, b) : { ...n, [key]: words.slice(a, b) });
      } else if (holds(n)) {
        const children = walk(n.children);
        if (children.length) out.push({ ...n, children });
      } else if (wordless(pos)) out.push(n);
    }
    return out;
  };
  return walk(nodes);
}

/** Where each sentence of `text` ends and the next one starts (the space between skipped): [{ end, next, words }], one a sentence; null when one cannot be found in the text. */
function boundaries(text) {
  const list = [];
  let at = 0;
  for (const s of sentencesOf(text)) {
    const start = text.indexOf(s, at);
    if (start === -1) return null;
    at = start + s.length;
    list.push({ end: at, next: at + /^\s*/.exec(text.slice(at))[0].length, words: wordCount(s) });
  }
  return list;
}

/** The boundary after which `cuts` (from boundaries) is nearest its middle by words, 1-based; an earlier one on a tie. */
function middle(cuts) {
  const total = cuts.reduce((n, c) => n + c.words, 0);
  let [best, bestGap, sum] = [0, Infinity, 0];
  for (let k = 1; k < cuts.length; k++) {
    sum += cuts[k - 1].words;
    const gap = Math.abs(2 * sum - total);
    if (gap < bestGap) [best, bestGap] = [k, gap];
  }
  return best;
}

/** A block id not in `taken`, from `id`: id-2, id-3… */
function freshId(id, taken) {
  let n = 2;
  while (taken.has(`${id}-${n}`)) n++;
  return `${id}-${n}`;
}

/**
 * The split quick fixes for `params` (an LSP codeAction request's) over `text`, on each paragraph its range
 * touches that lint flags long-paragraph or long-sentence. `options` are the lint choices: { ignore, maxWords, maxSentenceWords }.
 */
export function splitParagraphActions(text, params, options) {
  const only = params.context?.only;
  if (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  const want = ['long-paragraph', 'long-sentence'].filter((r) => !options.ignore.has(r));
  if (!want.length || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const lineOf = (offset) => positionAt(starts, offset).line;
  const [first, last] = [params.range?.start?.line ?? 0, params.range?.end?.line ?? Infinity];
  const uri = params.textDocument.uri;
  const found = [];
  const taken = new Set();
  eachBlock(blocks, (b, path) => {
    if (typeof b.id === 'string') taken.add(b.id);
    if (b.type !== 'paragraph' || !Array.isArray(b.content)) return;
    const pointer = docPointer(doc, path);
    if (!/\/\d+$/.test(pointer) || !offsets.has(pointer)) return;
    const start = offsets.get(pointer) + shift;
    const end = valueEnd(body, offsets.get(pointer)) + shift;
    if (lineOf(end) >= first && lineOf(start) <= last) found.push({ b, pointer, start, end });
  });
  const actions = [];
  for (const { b, pointer, start, end } of found) {
    const words = flat(b.content);
    const cuts = words === null ? null : boundaries(words);
    if (!cuts || cuts.length < 2) continue;
    const offers = [];
    if (want.includes('long-paragraph') && wordCount(toPlainText([b])) > options.maxWords) {
      const k = middle(cuts);
      offers.push({ k, rule: 'long-paragraph', title: `Split after sentence ${k}` });
    }
    if (want.includes('long-sentence')) {
      const long = cuts.map((c, i) => i + 1).filter((k) => k < cuts.length && cuts[k - 1].words > options.maxSentenceWords);
      for (const k of long) {
        if (offers.some((o) => o.k === k)) continue;
        offers.push({ k, rule: 'long-sentence', title: long.length > 1 ? `Start a new paragraph after sentence ${k}` : 'Start a new paragraph after this sentence' });
      }
    }
    const cut = pointer.lastIndexOf('/');
    const [listPointer, index] = [pointer.slice(0, cut), Number(pointer.slice(cut + 1))];
    const listIn = (root) => listPointer.split('/').slice(1).reduce((node, step) => node?.[step.replace(/~1/g, '/').replace(/~0/g, '~')], root);
    const indent = /^[ \t]*/.exec(text.slice(starts[lineOf(start)]))[0];
    const laidOut = (value) => jsonSafe(JSON.stringify(value, null, 2)).replace(/\n/g, `\n${indent}`);
    const range = { start: positionAt(starts, start), end: positionAt(starts, end) };
    const said = (rule) => (params.context?.diagnostics ?? []).filter((d) => d.code === rule && d.range?.start?.line >= lineOf(start) && d.range?.start?.line <= lineOf(end));
    for (const { k, rule, title } of offers) {
      const { end: stop, next } = cuts[k - 1];
      const head = part(b.content, 0, stop, (pos) => pos <= stop);
      const tail = part(b.content, next, Infinity, (pos) => pos > stop);
      if (!head.length || !tail.length) continue;
      const { id, ...rest } = b;
      const two = [{ ...b, content: head }, { type: b.type, ...(typeof id === 'string' ? { id: freshId(id, taken) } : {}), ...rest, content: tail }];
      const copy = JSON.parse(body);
      const list = listIn(copy);
      if (!Array.isArray(list)) continue;
      list.splice(index, 1, two[0], two[1]);
      if (!validate(copy).ok) continue;
      actions.push({ title, kind: KIND, diagnostics: said(rule), edit: { changes: { [uri]: [{ range, newText: two.map(laidOut).join(`,\n${indent}`) }] } } });
    }
  }
  return actions;
}
