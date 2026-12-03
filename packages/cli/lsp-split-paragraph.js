// SPDX-License-Identifier: Apache-2.0
// Quick fixes of `portable-doc lsp` for a paragraph lint finds too long. On a long-paragraph warning,
// Split at sentence N cuts it at the sentence boundary nearest its middle by words; on a long-sentence
// warning in a paragraph of several sentences, Start a new paragraph after this sentence cuts it after
// that sentence. Sentences are cut as readability.js cuts them. The inline nodes are divided at the cut,
// a mark or link spanning it carried into both halves; the first half keeps the block id and the second
// gets a fresh one. The edit is laid out as format writes it and offered only when the doc it gives
// validates. A cut that falls inside a node other than a text leaf, a doc over MAX_DOC_BYTES, or one a
// rewrite would change a value of, gets none.

import { validate } from '@portable-doc/validate';
import { toPlainText } from '@portable-doc/text';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { lint } from './commands/lint.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { wordCount } from './doc-stats.js';
import { lossyAt } from './json.js';
import { proseSentences, sentencesOf } from './readability.js';
import { isRenderable, jsonSafe } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

const KIND = 'quickfix';
const RULES = ['long-paragraph', 'long-sentence'];
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isLeaf = (n) => isMap(n) && n.type === 'text' && typeof n.value === 'string' && !Object.hasOwn(n, 'children');
const isWrap = (n) => isMap(n) && Array.isArray(n.children) && n.children.length > 0;
// Any other inline node is whole: its words as plain text writes them, on one side of the cut or the other.
const wholeText = (n) => toPlainText([{ type: 'paragraph', content: [n] }]);

/** The inline nodes' flat text, and the ranges [from, to) of it that sit in text leaves, which alone may be cut. */
function flatten(nodes) {
  let text = '';
  const cuttable = [];
  const walk = (list) => {
    for (const n of list) {
      if (isLeaf(n)) {
        cuttable.push([text.length, text.length + n.value.length]);
        text += n.value;
      } else if (isWrap(n)) walk(n.children);
      else text += wholeText(n);
    }
  };
  walk(nodes);
  return { text, cuttable };
}

/**
 * The inline nodes of one side of a cut: before `cut.end` (first) or from `cut.next` (not first). Text leaves
 * are sliced; a mark or link is kept around what it holds on that side; a whole node goes to the first side
 * when it starts at or before the cut, else to the second.
 */
function slice(nodes, cut, first) {
  const [from, to] = first ? [0, cut.end] : [cut.next, Infinity];
  let at = 0;
  const part = (list) =>
    list.flatMap((n) => {
      if (isLeaf(n)) {
        const [start, end] = [at, (at += n.value.length)];
        const value = n.value.slice(Math.max(0, from - start), Math.max(0, Math.min(end, to) - start));
        return value === '' ? [] : [{ ...n, value }];
      }
      if (isWrap(n)) {
        const children = part(n.children);
        return children.length ? [{ ...n, children }] : [];
      }
      const start = at;
      at += wholeText(n).length;
      return start <= cut.end === first ? [n] : [];
    });
  return part(nodes);
}

/** Each sentence boundary of a paragraph: { end, next, words } where the first half's text ends, the second's starts, and the words before it. */
function boundaries(content) {
  const { text, cuttable } = flatten(content);
  const sentences = sentencesOf(text);
  const out = [];
  let from = 0;
  let words = 0;
  const spans = [];
  for (const s of sentences) {
    const start = text.indexOf(s, from);
    if (start < 0) return null;
    spans.push([start, start + s.length]);
    from = start + s.length;
  }
  for (let i = 0; i < spans.length - 1; i++) {
    words += wordCount(sentences[i]);
    const [end, next] = [spans[i][1], spans[i + 1][0]];
    // The space between the sentences is dropped, so it must sit wholly in text leaves.
    const inLeaves = [...Array(next - end).keys()].every((k) => cuttable.some(([a, b]) => end + k >= a && end + k < b));
    out.push(inLeaves && /^\s+$/.test(text.slice(end, next)) ? { end, next, words } : null);
  }
  return { list: out, total: words + wordCount(sentences.at(-1) ?? '') };
}

/** A fresh id like `id`: id-2, id-3 and on, the first no block in `doc` has. */
function freshId(doc, id) {
  const taken = new Set();
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b) => typeof b.id === 'string' && taken.add(b.id));
  let n = 2;
  while (taken.has(`${id}-${n}`)) n++;
  return `${id}-${n}`;
}

/** The split quick fixes for `params` (an LSP codeAction request's) over `text`; `options` are the lint choices. */
export function splitParagraphActions(text, params, options) {
  const only = params.context?.only;
  if (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const [first, last] = [params.range?.start?.line ?? 0, params.range?.end?.line ?? Infinity];
  const lineOf = (offset) => positionAt(starts, offset).line;
  const problems = lint(Array.isArray(doc) ? doc : doc.blocks, options).filter((p) => RULES.includes(p.rule) && !options.ignore?.has(p.rule));
  const uri = params.textDocument.uri;
  const actions = [];
  const seen = new Set();
  for (const p of problems) {
    const pointer = docPointer(doc, p.path);
    const start = offsets.get(pointer);
    if (start === undefined || seen.has(`${p.rule} ${pointer}`) || lineOf(start + shift) < first || lineOf(start + shift) > last) continue;
    seen.add(`${p.rule} ${pointer}`);
    const steps = pointer.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
    const parent = steps.slice(0, -1).reduce((node, step) => node?.[step], doc);
    const b = parent?.[steps.at(-1)];
    if (!Array.isArray(parent) || b?.type !== 'paragraph' || !Array.isArray(b.content)) continue;
    const cuts = boundaries(b.content);
    if (!cuts || !cuts.list.length) continue;
    const said = (params.context?.diagnostics ?? []).filter((d) => d.code === p.rule && d.range?.start?.line === lineOf(start + shift));
    const offers = [];
    if (p.rule === 'long-paragraph') {
      // The boundary whose words before it come nearest half the paragraph's; the earlier on a tie.
      let best = -1;
      cuts.list.forEach((c, i) => c && (best < 0 || Math.abs(c.words * 2 - cuts.total) < Math.abs(cuts.list[best].words * 2 - cuts.total)) && (best = i));
      if (best >= 0) offers.push({ title: `Split at sentence ${best + 1}: a new paragraph after it`, cut: cuts.list[best] });
    } else {
      const sentences = proseSentences([b]);
      if (sentences.length !== cuts.list.length + 1) continue;
      const long = sentences.flatMap((s, i) => (s.words.length > options.maxSentenceWords && cuts.list[i] ? [i] : []));
      for (const i of long) offers.push({ title: long.length > 1 ? `Start a new paragraph after sentence ${i + 1}` : 'Start a new paragraph after this sentence', cut: cuts.list[i] });
    }
    const end = valueEnd(body, start);
    const indent = /^[ \t]*/.exec(text.slice(starts[lineOf(start + shift)]))[0];
    for (const { title, cut } of offers) {
      const one = { ...b, content: slice(b.content, cut, true) };
      const two = { ...b, ...(typeof b.id === 'string' ? { id: freshId(doc, b.id) } : {}), content: slice(b.content, cut, false) };
      const copy = JSON.parse(body);
      const list = steps.slice(0, -1).reduce((node, step) => node[step], copy);
      list.splice(Number(steps.at(-1)), 1, one, two);
      if (!validate(copy).ok) continue;
      const newText = [one, two].map((x) => jsonSafe(JSON.stringify(x, null, 2)).replace(/\n/g, `\n${indent}`)).join(`,\n${indent}`);
      const range = { start: positionAt(starts, start + shift), end: positionAt(starts, end + shift) };
      actions.push({ title, kind: KIND, diagnostics: said, edit: { changes: { [uri]: [{ range, newText }] } } });
    }
  }
  return actions;
}
