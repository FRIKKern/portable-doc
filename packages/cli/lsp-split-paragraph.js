// SPDX-License-Identifier: Apache-2.0
// Quick fixes of `portable-doc lsp` that cut a long paragraph in two. On a long-paragraph warning,
// Split at sentence N cuts at the sentence boundary nearest the paragraph's middle by words (boundary N
// is the one after sentence N; sentences as readability.js's sentencesOf cuts them). On a long-sentence
// warning in a paragraph of several sentences, Start a new paragraph after this sentence cuts after it.
// The inline nodes divide at the cut, a mark or link spanning it carried into both halves; the first
// half keeps the block id and the second gets a fresh one. An action is offered only when the doc it
// gives validates; a doc over MAX_DOC_BYTES, or one a rewrite would change a value of, gets none.

import { MAX_VALUE_DEPTH, validate } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { lint } from './commands/lint.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { lossyAt } from './json.js';
import { sentencesOf } from './readability.js';
import { isRenderable, jsonSafe } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

const KIND = 'quickfix';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (n) => isMap(n) && n.type === 'text' && typeof n.value === 'string';
const childrenOf = (n) => (isMap(n) && !isText(n) && Array.isArray(n.children) ? n.children : null);
// Any other inline node is one run no cut falls inside: its value with spaces closed up, at least one character.
const atom = (n) => (isMap(n) && typeof n.value === 'string' ? n.value.replace(/\s/gu, '_') : '') || '_';
// Where sentencesOf cuts: a line break, or the space after . ! ? or … (a closing quote or bracket may follow).
const BOUNDARY = /\s*\n\s*|(?<=[.!?…]["'”’»)\]]*)\s+/gu;
const wordsIn = (s) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** The words of inline `nodes` as one string; null when they nest deeper than validate's MAX_VALUE_DEPTH. */
function flat(nodes, depth = 0) {
  if (depth > MAX_VALUE_DEPTH) return null;
  let out = '';
  for (const n of nodes) {
    const kids = childrenOf(n);
    const part = isText(n) ? n.value : kids ? flat(kids, depth + 1) : atom(n);
    if (part === null) return null;
    out += part;
  }
  return out;
}

/** The inline nodes holding [from, to) of flat(nodes): a node across either end keeps its part, so a mark or link over the cut wraps both halves. */
function slice(nodes, from, to, at = 0) {
  const out = [];
  for (const n of nodes) {
    const kids = childrenOf(n);
    if (kids) {
      const inner = slice(kids, from, to, at);
      if (inner.nodes.length) out.push({ ...n, children: inner.nodes });
      at = inner.at;
    } else if (isText(n)) {
      const part = n.value.slice(Math.max(0, from - at), Math.max(0, to - at));
      if (part !== '') out.push({ ...n, value: part });
      at += n.value.length;
    } else {
      if (at >= from && at < to) out.push(n);
      at += atom(n).length;
    }
  }
  return { nodes: out, at };
}

/** The places `whole` may be cut between two sentences: [{ from, to, n, before, begin, words }], n the sentences before the cut, before their words, begin and words sentence n's start and words. */
function boundaries(whole) {
  const cuts = [];
  let [last, n, before, begin, words] = [0, 0, 0, 0, 0];
  const piece = (end) => {
    const s = whole.slice(last, end);
    return sentencesOf(s).length > 0 ? wordsIn(s) : null;
  };
  for (const m of whole.matchAll(BOUNDARY)) {
    const w = piece(m.index);
    if (w !== null) [n, before, begin, words] = [n + 1, before + w, last, w];
    if (n > 0 && cuts.at(-1)?.n !== n) cuts.push({ from: m.index, to: m.index + m[0].length, n, before, begin, words });
    last = m.index + m[0].length;
  }
  const tail = piece(whole.length);
  const total = n + (tail === null ? 0 : 1);
  return { cuts: cuts.filter((c) => c.n < total), allWords: before + (tail ?? 0) };
}

/** A block id no block in `blocks` has: `id`-2, -3 and on. */
function freshId(blocks, id) {
  const taken = new Set();
  eachBlock(blocks, (b) => isMap(b) && typeof b.id === 'string' && taken.add(b.id));
  let k = 2;
  while (taken.has(`${id}-${k}`)) k++;
  return `${id}-${k}`;
}

/** The split quick fixes for `params` (an LSP codeAction request's) over `text`; `options` are the lint choices. */
export function splitParagraphActions(text, params, options) {
  const only = params.context?.only;
  if (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const rules = ['long-paragraph', 'long-sentence'].filter((r) => !options.ignore.has(r));
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const lineOf = (offset) => positionAt(starts, offset).line;
  const [first, last] = [params.range?.start?.line ?? 0, params.range?.end?.line ?? Infinity];
  // The paragraphs starting on the asked lines, before lint runs: { path: { b, pointer, start, found } }.
  const flagged = new Map();
  eachBlock(blocks, (b, path) => {
    const pointer = docPointer(doc, path);
    if (!isMap(b) || b.type !== 'paragraph' || !offsets.has(pointer)) return;
    const start = offsets.get(pointer) + shift;
    if (lineOf(start) >= first && lineOf(start) <= last) flagged.set(path, { b, pointer, start, found: new Set() });
  });
  if (!flagged.size || !rules.length) return [];
  for (const p of lint(blocks, options)) if (rules.includes(p.rule)) flagged.get(p.path)?.found.add(p.rule);
  const said = (code, offset) => (params.context?.diagnostics ?? []).filter((d) => d.code === code && d.range?.start?.line === lineOf(offset));
  const uri = params.textDocument.uri;
  const actions = [];
  for (const { b, pointer, start, found } of flagged.values()) {
    if (!found.size) continue;
    const cut = pointer.lastIndexOf('/');
    const [listPointer, index] = [pointer.slice(0, cut), Number(pointer.slice(cut + 1))];
    const listIn = (root) => listPointer.split('/').slice(1).reduce((node, step) => node?.[step.replace(/~1/g, '/').replace(/~0/g, '~')], root);
    const nodes = Array.isArray(b.content) ? b.content : typeof b.text === 'string' ? null : [];
    const whole = nodes ? flat(nodes) : b.text;
    if (whole === null) continue;
    const { cuts, allWords } = boundaries(whole);
    if (!cuts.length) continue;
    const choices = [];
    if (found.has('long-paragraph')) {
      const middle = cuts.reduce((best, c) => (Math.abs(c.before - allWords / 2) < Math.abs(best.before - allWords / 2) ? c : best));
      choices.push({ title: `Split at sentence ${middle.n}`, code: 'long-paragraph', at: middle });
    }
    if (found.has('long-sentence')) {
      const long = cuts.filter((c) => c.words > options.maxSentenceWords);
      for (const c of long) {
        const opening = whole.slice(c.begin, c.from).split(/\s+/).slice(0, 6).join(' ');
        choices.push({ title: `Start a new paragraph after this sentence${long.length > 1 ? ` ("${opening}…")` : ''}`, code: 'long-sentence', at: c });
      }
    }
    const end = valueEnd(body, start - shift) + shift;
    const indent = /^[ \t]*/.exec(text.slice(starts[lineOf(start)]))[0];
    const laidOut = (value) => jsonSafe(JSON.stringify(value, null, 2)).replace(/\n/g, `\n${indent}`);
    for (const { title, code, at } of choices) {
      const halves = [[0, at.from], [at.to, whole.length]].map(([from, to]) => (nodes ? { content: slice(nodes, from, to).nodes } : { text: whole.slice(from, to) }));
      // The second half takes the paragraph's other fields, with a fresh id in place of its id.
      const { id, ...others } = b;
      const head = { ...b, ...halves[0] };
      const tail = { type: b.type, ...(Object.hasOwn(b, 'id') ? { id: freshId(blocks, id) } : {}), ...others, ...halves[1] };
      const copy = JSON.parse(body);
      listIn(copy).splice(index, 1, head, tail);
      if (!validate(copy).ok) continue;
      const range = { start: positionAt(starts, start), end: positionAt(starts, end) };
      actions.push({ title, kind: KIND, diagnostics: said(code, start), edit: { changes: { [uri]: [{ range, newText: `${laidOut(head)},\n${indent}${laidOut(tail)}` }] } } });
    }
  }
  return actions;
}
