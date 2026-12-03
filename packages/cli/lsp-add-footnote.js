// SPDX-License-Identifier: Apache-2.0
// Footnote actions in `portable-doc lsp`: Add footnote here, with the cursor in a text value, inserts a [n]
// marker, n its reading-order place among the doc's markers, and note n ("…" to write over) in the footnote
// block (a new block at the end of the doc when it has none); Remove this footnote, on a marker, takes it out
// and its note with it when no other marker names that note. The markers and notes after it are renumbered.
// Markers and the block are read as the writers read them (footnoteMarkers, footnoteBlock and renumberMarkers
// in @portable-doc/text). Each edit is the whole doc laid out as format writes it, offered only when it validates.

import { footnoteBlock, footnoteMarkers, renumberMarkers } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonText } from './shared.js';
import { unitOffsets } from './lsp-footnotes.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

// Its own sub-kind, so a client asking for refactors gets them and the other rewrites stay apart.
const KIND = 'refactor.rewrite.footnote';
// The new note's words, for the writer to write over.
const NOTE_TEXT = '…';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const steps = (pointer) => pointer.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
const nodeAt = (root, pointer) => steps(pointer).reduce((node, step) => node?.[step], root);

/**
 * The text node whose value string holds body offset `offset`: { path (its pointer under /blocks), start (the
 * value's opening quote in the body), value, index (the UTF-16 units of the value before the cursor) }; null
 * off one, or in a footnote block's notes or code, where the writers read no marker.
 */
function textAt(doc, body, offsets, offset) {
  const root = Array.isArray(doc) ? { blocks: doc } : doc;
  for (const [pointer, start] of offsets) {
    if (!pointer.endsWith('/value') || body[start] !== '"' || offset <= start || offset >= valueEnd(body, start)) continue;
    const path = Array.isArray(doc) ? `/blocks${pointer.slice(0, -'/value'.length)}` : pointer.slice(0, -'/value'.length);
    if (!path.startsWith('/blocks/')) continue;
    let node = root;
    let inside = true;
    for (const step of steps(path)) {
      node = node?.[step];
      if (isMap(node) && (node.type === 'footnote' || node.type === 'code')) inside = false;
    }
    if (!inside || !isMap(node) || node.type !== 'text' || typeof node.value !== 'string') continue;
    const units = unitOffsets(body, start);
    return { path, start, value: node.value, index: units.slice(0, -1).filter((u) => u < offset).length };
  }
  return null;
}

/** Add footnote here and Remove this footnote for `params` (an LSP codeAction request's) over `text`. */
export function footnoteActions(text, params) {
  const only = params.context?.only;
  if (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const offsets = pointerOffsets(body);
  const starts = lineStarts(text);
  const node = textAt(doc, body, offsets, offsetAt(text, starts, params.range?.start) - shift);
  if (!node) return [];
  const blocksOf = (d) => (Array.isArray(d) ? d : d.blocks);
  const found = footnoteBlock(blocksOf(doc));
  // With no footnote block a [1] in the text is plain words, as the hints read it: none are markers.
  const markers = found ? footnoteMarkers(blocksOf(doc)) : [];
  const valueStart = (path) => offsets.get(Array.isArray(doc) ? `${path.slice('/blocks'.length)}/value` : `${path}/value`);
  // This node's markers with their places in its value: each is the next [n] from the last, as footnoteSites finds them.
  const mine = [];
  for (const { n, at } of markers) {
    if (at !== node.path) continue;
    const from = mine.at(-1)?.end ?? 0;
    const index = node.value.indexOf(`[${n}]`, from);
    if (index !== -1) mine.push({ n, start: index, end: index + `[${n}]`.length });
  }
  const actions = [];
  const renumbered = (s, renumber) => {
    const one = [{ type: 'text', value: s }];
    renumberMarkers(one, renumber);
    return one[0].value;
  };
  // Pushes the action `title`: the doc with `left` + `middle` + `right` as this node's value, `renumber` applied to every other
  // marker and `notes` run on its block list; none when that would not validate.
  const rewrite = (title, left, middle, right, renumber, notes) => {
    const copy = JSON.parse(body);
    const blocks = blocksOf(copy);
    renumberMarkers(blocks, renumber);
    nodeAt(Array.isArray(copy) ? { blocks: copy } : copy, node.path).value = renumbered(left, renumber) + middle + renumbered(right, renumber);
    notes(blocks);
    if (!validate(copy).ok) return;
    const range = { start: positionAt(starts, shift), end: positionAt(starts, text.length) };
    actions.push({ title, kind: KIND, edit: { changes: { [params.textDocument.uri]: [{ range, newText: jsonText(copy) }] } } });
  };
  const k = node.index;
  if (!mine.some((m) => m.start < k && k < m.end)) {
    const notes = found ? found.block.notes.length : 0;
    const before = markers.filter((m) => m.at !== node.path && (valueStart(m.at) ?? Infinity) < node.start).length + mine.filter((m) => m.end <= k).length;
    const n = Math.min(before + 1, notes + 1);
    const up = new Map(markers.filter((m) => m.n >= n).map((m) => [m.n, m.n + 1]));
    rewrite('Add footnote here', node.value.slice(0, k), `[${n}]`, node.value.slice(k), up, (blocks) => {
      if (found) blocks[found.index].notes.splice(n - 1, 0, { text: NOTE_TEXT });
      else blocks.push({ type: 'footnote', notes: [{ text: NOTE_TEXT }] });
    });
  }
  const on = found && mine.find((m) => m.start <= k && k <= m.end);
  if (on) {
    // A note another marker still names stays, and so do the numbers.
    const drop = on.n <= found.block.notes.length && markers.filter((m) => m.n === on.n).length === 1;
    const down = drop ? new Map(markers.filter((m) => m.n > on.n).map((m) => [m.n, m.n - 1])) : new Map();
    rewrite('Remove this footnote', node.value.slice(0, on.start), '', node.value.slice(on.end), down, (blocks) => {
      if (!drop) return;
      blocks[found.index].notes.splice(on.n - 1, 1);
      if (!blocks[found.index].notes.length) blocks.splice(found.index, 1);
    });
  }
  return actions;
}
