// SPDX-License-Identifier: Apache-2.0
// Footnotes added and removed in `portable-doc lsp`. With the cursor in a text value, Add footnote here
// writes a [n] marker there, n one past the highest note a marker before it refers to, adds note n ("…",
// for the writer to fill in) to the doc's footnote block, made at the end of the doc when there is none,
// and writes each later marker and note one higher. On a [n] marker, Remove this footnote takes it out,
// with note n when no other marker refers to it, and writes each later one one lower. Markers, the block and
// the renumbering are the footnote import's (footnoteMarkers, footnoteBlock and renumberMarkers in
// @portable-doc/text), and a [n] counts only when the block holds note n. Each is one edit of the whole
// doc, laid out as format writes it; a doc over MAX_DOC_BYTES, or one a rewrite would change, gets none.

import { footnoteBlock, footnoteMarkers, renumberMarkers } from '@portable-doc/text';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonText } from './shared.js';
import { footnoteSites, unitOffsets } from './lsp-footnotes.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

// Its own sub-kind, so a client asking for refactors gets them and the block refactors stay apart.
const KIND = 'refactor.rewrite.footnote';
/** A new note's text, for the writer to fill in. */
export const NOTE = '…';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** Each text node of `value` and its pointer from `at`, in the order footnoteMarkers reads them: footnote blocks and code left out. */
function textNodes(value, at, out = []) {
  if (Array.isArray(value)) value.forEach((v, i) => textNodes(v, `${at}/${i}`, out));
  else if (isMap(value) && value.type !== 'footnote' && value.type !== 'code') {
    if (value.type === 'text' && typeof value.value === 'string') out.push({ node: value, at });
    else for (const [key, child] of Object.entries(value)) textNodes(child, `${at}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`, out);
  }
  return out;
}

/** `[from, from + 1, … to]` each mapped to itself plus `by`. */
const shifted = (from, to, by) => new Map(Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => [from + i, from + i + by]));

/** Add footnote here and Remove this footnote for `params` (an LSP codeAction request's) over `text`, at the cursor. */
export function footnoteActions(text, params) {
  const only = params.context?.only;
  if (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, params.range?.start);
  const offsets = pointerOffsets(body);
  const nodes = textNodes(blocksOf(doc), '/blocks');
  // The text value under the cursor: its place in `nodes`, its characters' offsets and the cursor's place in it.
  let k = -1;
  let units;
  let cut;
  for (let i = 0; i < nodes.length && k === -1; i++) {
    const start = offsets.get(docPointer(doc, `${nodes[i].at}/value`));
    if (start === undefined || body[start] !== '"' || offset <= start + shift || offset >= valueEnd(body, start) + shift) continue;
    [k, units] = [i, unitOffsets(body, start)];
    cut = units.findIndex((u) => u + shift >= offset);
  }
  if (k === -1) return [];
  const value = nodes[k].node.value;
  if (/[\uD800-\uDBFF]/.test(value[cut - 1] ?? '')) cut++; // not between the halves of a character
  const count = footnoteBlock(blocksOf(doc))?.block.notes.length ?? 0;
  const inNode = (footnoteSites(text)?.markers ?? []).filter((m) => m.n <= count && m.start >= units[0] + shift && m.end <= units.at(-1) + shift);
  const uri = params.textDocument.uri;
  const whole = (copy) => ({ changes: { [uri]: [{ range: { start: positionAt(starts, shift), end: positionAt(starts, text.length) }, newText: jsonText(copy) }] } });
  const actions = [];

  if (!inNode.some((m) => m.start < offset && offset < m.end)) {
    const order = new Map(nodes.map((t, i) => [t.at, i]));
    const before = [...footnoteMarkers(blocksOf(doc)).filter((m) => order.get(m.at) < k), ...footnoteMarkers([{ type: 'text', value: value.slice(0, cut) }])];
    const n = before.reduce((most, m) => (m.n <= count ? Math.max(most, m.n) : most), 0) + 1;
    const copy = JSON.parse(body);
    const blocks = blocksOf(copy);
    const { node } = textNodes(blocks, '/blocks')[k];
    // Its two sides renumbered on their own, so the new marker is not.
    const sides = [{ type: 'text', value: value.slice(0, cut) }, { type: 'text', value: value.slice(cut) }];
    node.value = '';
    const renumber = shifted(n, count, 1);
    renumberMarkers(blocks, renumber);
    renumberMarkers(sides, renumber);
    node.value = `${sides[0].value}[${n}]${sides[1].value}`;
    const found = footnoteBlock(blocks);
    if (found) found.block.notes.splice(n - 1, 0, { text: NOTE });
    else blocks.push({ type: 'footnote', notes: [{ text: NOTE }] });
    actions.push({ title: 'Add footnote here', kind: KIND, edit: whole(copy) });
  }

  const on = inNode.find((m) => m.start <= offset && offset <= m.end);
  const at = on ? units.indexOf(on.start - shift) : -1;
  if (at !== -1) {
    const copy = JSON.parse(body);
    const blocks = blocksOf(copy);
    const { node } = textNodes(blocks, '/blocks')[k];
    node.value = value.slice(0, at) + value.slice(at + `[${on.n}]`.length);
    if (footnoteMarkers(blocksOf(doc)).filter((m) => m.n === on.n).length === 1) {
      const found = footnoteBlock(blocks);
      found.block.notes.splice(on.n - 1, 1);
      renumberMarkers(blocks, shifted(on.n + 1, count, -1));
      // A block left with no notes and nothing else of its own goes too.
      if (!found.block.notes.length && Object.keys(found.block).every((key) => key === 'type' || key === 'notes')) blocks.splice(found.index, 1);
    }
    actions.push({ title: 'Remove this footnote', kind: KIND, edit: whole(copy) });
  }
  return actions;
}
