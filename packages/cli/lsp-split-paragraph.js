// SPDX-License-Identifier: Apache-2.0
// Quick fixes of `portable-doc lsp` for a paragraph lint finds too long: on a long-paragraph warning,
// "Split after sentence N of M" at the sentence boundary nearest the middle by words; on a long-sentence
// warning in a paragraph of several sentences, "Start a new paragraph after this sentence". Sentences are
// cut as readability cuts them (sentencesOf). The paragraph becomes two: its inline nodes divided at the
// boundary, a mark or link that spans it carried into both halves, the first half keeping the block id and
// the second given a fresh one. A fix is offered only when the doc it gives validates; a locked paragraph,
// a cut through anything but plain text, or a doc over MAX_DOC_BYTES or one a rewrite would change, gets none.

import { validate } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { wordCount } from './doc-stats.js';
import { lossyAt } from './json.js';
import { proseSentences, sentencesOf } from './readability.js';
import { isRenderable, jsonSafe } from './shared.js';
import { shown } from './words.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCarrier = (n) => isMap(n) && Array.isArray(n.children) && n.children.length > 0;
// How many characters an inline leaf takes in the paragraph's words: a value's own, anything else one.
const size = (n) => (isMap(n) && typeof n.value === 'string' ? n.value.length : 1);
const plainOf = (nodes) => nodes.map((n) => (isCarrier(n) ? plainOf(n.children) : isMap(n) && typeof n.value === 'string' ? n.value : '\uFFFC')).join('');

/** The inline nodes covering characters [from, to) of plainOf(nodes), carriers kept around their part; null when the cut goes through a leaf that is not text. */
export function piece(nodes, from, to) {
  let at = 0;
  let whole = true;
  const walk = (list) => {
    const out = [];
    for (const n of list) {
      if (isCarrier(n)) {
        const kids = walk(n.children);
        if (kids.length) out.push({ ...n, children: kids });
        continue;
      }
      const [a, b] = [Math.max(from, at), Math.min(to, at + size(n))];
      if (a < b) {
        if (a === at && b === at + size(n)) out.push(n);
        else if (n.type === 'text') out.push({ ...n, value: n.value.slice(a - at, b - at) });
        else whole = false;
      }
      at += size(n);
    }
    return out;
  };
  const out = walk(nodes);
  return whole ? out : null;
}

/** Each sentence of `plain` as { start, end, words }; null when one cannot be placed. */
function spansOf(plain) {
  const spans = [];
  let at = 0;
  for (const s of sentencesOf(plain)) {
    const start = plain.indexOf(s, at);
    if (start < 0) return null;
    spans.push({ start: start + s.length - s.trimStart().length, end: start + s.trimEnd().length, words: wordCount(s) });
    at = start + s.length;
  }
  return spans;
}

/** Every string id in `value`, however deep. */
function idsIn(value, out = new Set()) {
  if (Array.isArray(value)) for (const v of value) idsIn(v, out);
  else if (isMap(value)) for (const [k, v] of Object.entries(value)) k === 'id' && typeof v === 'string' ? out.add(v) : idsIn(v, out);
  return out;
}

/** Paragraph `b` as two paragraphs, cut after sentence `k` (1-based) of `spans`; null when only space may lie between the two and does not. */
function split(b, nodes, plain, spans, k, used) {
  if (!/^\s*$/.test(plain.slice(spans[k - 1].end, spans[k].start))) return null;
  const [first, second] = [piece(nodes, 0, spans[k - 1].end), piece(nodes, spans[k].start, plain.length)];
  if (!first || !second) return null;
  const { text: _text, content: _content, ...rest } = b;
  let id;
  if (typeof b.id === 'string') {
    let n = 2;
    while (used.has(`${b.id}-${n}`)) n++;
    id = `${b.id}-${n}`;
  }
  return [
    { ...rest, content: first },
    { ...rest, ...(id === undefined ? {} : { id }), content: second },
  ];
}

/** The split quick fixes for the long-paragraph and long-sentence diagnostics a codeAction request (`params`) carries over `text`. */
export function splitParagraphFixes(text, params) {
  const only = params.context?.only;
  if (only && !only.some((k) => k === 'quickfix' || 'quickfix'.startsWith(`${k}.`))) return [];
  const said = (params.context?.diagnostics ?? []).filter((d) => (d?.code === 'long-paragraph' || d?.code === 'long-sentence') && d.range?.start);
  if (!said.length || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  // Each paragraph by where its JSON starts, as a diagnostic's range starts there.
  const paragraphs = new Map();
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b, path) => {
    const pointer = docPointer(doc, path);
    if (!isMap(b) || b.type !== 'paragraph' || !offsets.has(pointer)) return;
    const start = offsets.get(pointer) + shift;
    const at = positionAt(starts, start);
    paragraphs.set(`${at.line}:${at.character}`, { b, pointer, start });
  });
  const used = idsIn(doc);
  const uri = params.textDocument.uri;
  return said.flatMap((d) => {
    const found = paragraphs.get(`${d.range.start.line}:${d.range.start.character}`);
    if (!found) return [];
    const { b, pointer, start } = found;
    if (b.locked === true || (Array.isArray(b.content) && Object.hasOwn(b, 'text'))) return [];
    const nodes = Array.isArray(b.content) ? b.content : typeof b.text === 'string' ? [{ type: 'text', value: b.text }] : [];
    const plain = plainOf(nodes);
    const spans = spansOf(plain);
    if (!spans || spans.length < 2) return [];
    let ks;
    let title;
    if (d.code === 'long-paragraph') {
      // Boundaries nearest the middle by words first: the nearest one that cuts cleanly is offered.
      const total = spans.reduce((n, s) => n + s.words, 0);
      let run = 0;
      ks = spans.slice(0, -1).map((s, i) => ({ k: i + 1, gap: Math.abs((run += s.words) - total / 2) })).sort((x, y) => x.gap - y.gap).map((x) => x.k);
      title = (k) => `Split after sentence ${k} of ${spans.length}`;
    } else {
      // The warned sentence, found as lint names it: by its first six words.
      const prose = proseSentences([b]);
      const i = prose.findIndex((s) => d.message?.startsWith(`the sentence "${shown(s.words.slice(0, 6).join(' '))}…"`));
      if (prose.length !== spans.length || i < 0 || i + 1 >= spans.length) return [];
      ks = [i + 1];
      title = () => 'Start a new paragraph after this sentence';
    }
    for (const k of ks) {
      const blocks = split(b, nodes, plain, spans, k, used);
      if (!blocks) continue;
      const cut = pointer.lastIndexOf('/');
      const copy = JSON.parse(body);
      const list = pointer.slice(0, cut).split('/').slice(1).reduce((node, step) => node?.[step.replace(/~1/g, '/').replace(/~0/g, '~')], copy);
      list.splice(Number(pointer.slice(cut + 1)), 1, blocks[0], blocks[1]);
      // A doc that fails here fails at every boundary, so no other is tried.
      if (!validate(copy).ok) return [];
      const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, start).line]))[0];
      const laidOut = (value) => jsonSafe(JSON.stringify(value, null, 2)).replace(/\n/g, `\n${indent}`);
      const range = { start: positionAt(starts, start), end: positionAt(starts, valueEnd(body, start - shift) + shift) };
      return [{ title: title(k), kind: 'quickfix', diagnostics: [d], edit: { changes: { [uri]: [{ range, newText: blocks.map(laidOut).join(`,\n${indent}`) }] } } }];
    }
    return [];
  });
}
