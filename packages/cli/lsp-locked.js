// SPDX-License-Identifier: Apache-2.0
// Locked blocks in `portable-doc lsp`: an inlay hint "🔒 locked" at the start of each block with locked: true,
// a hover on its "locked" key with the reason and date meta.locks gives it (keyed by block id, or a list of
// { id, reason, date }), and a warning, locked-edit, when the open doc's text of a block locked in the last
// saved text differs from it, with the quick fix Revert block that puts the saved text back. Inside a locked
// block no other action that rewrites content is offered: only source actions and Revert block. A doc over
// MAX_DOC_BYTES gets none of these.

import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { markdownText } from './markdown-text.js';

export const REVERT = 'Revert block';
const WARNING = 2;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Each block of a doc's text as { block, path, start, end } (offsets in the text), with `locked` true for a locked one; null for bad JSON or too big. */
function blocksOf(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const parsed = parseText(text);
  if (!parsed) return null;
  const { body, shift, doc } = parsed;
  const at = pointerOffsets(body);
  const out = [];
  eachBlock(Array.isArray(doc) ? doc : doc?.blocks, (block, path) => {
    const pointer = docPointer(doc, path);
    if (!at.has(pointer)) return;
    const start = at.get(pointer) + shift;
    out.push({ block, path, pointer, start, end: valueEnd(text, start), locked: block.locked === true, keyAt: at.get(`${pointer}/locked`) });
  });
  return { doc, out, shift };
}

/** meta.locks' entry for a block: { reason, date } or null. */
function lockOf(doc, block) {
  const locks = isMap(doc) && isMap(doc.meta) ? doc.meta.locks : undefined;
  if (typeof block.id !== 'string') return null;
  const entry = Array.isArray(locks) ? locks.find((l) => isMap(l) && l.id === block.id) : isMap(locks) ? locks[block.id] : undefined;
  if (typeof entry === 'string') return { reason: entry };
  return isMap(entry) ? { reason: typeof entry.reason === 'string' ? entry.reason : undefined, date: typeof entry.date === 'string' ? entry.date : undefined } : null;
}

// The reason and date are the doc's words: escaped, so a reason cannot show an image (loaded on hover) or a link.
const lockText = (lock) => ['🔒 **Locked block**', lock?.reason && `Reason: ${markdownText(lock.reason)}`, lock?.date && `Locked on: ${markdownText(lock.date)}`].filter(Boolean).join('\n\n');

/** The lock inlay hints of a doc's text whose places fall inside `range`. */
export function lockHints(text, range) {
  const found = blocksOf(text);
  if (!found) return [];
  const starts = lineStarts(text);
  const from = offsetAt(text, starts, range?.start ?? { line: 0, character: 0 });
  const to = range?.end ? offsetAt(text, starts, range.end) : text.length;
  return found.out
    .filter((b) => b.locked && b.start >= from && b.start <= to)
    .map((b) => ({ position: positionAt(starts, b.start), label: '🔒 locked', paddingRight: true, tooltip: { kind: 'markdown', value: lockText(lockOf(found.doc, b.block)) } }));
}

/** The hover on a locked block's "locked" key or value: the lock with its reason and date; else null. */
export function lockHover(text, position) {
  const found = blocksOf(text);
  if (!found) return null;
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position);
  for (const b of found.out) {
    if (!b.locked || b.keyAt === undefined) continue;
    const valueAt = b.keyAt + found.shift;
    const keyAt = text.lastIndexOf('"locked"', valueAt);
    if (keyAt < b.start || offset < keyAt || offset > valueEnd(text, valueAt)) continue;
    return { contents: { kind: 'markdown', value: lockText(lockOf(found.doc, b.block)) }, range: { start: positionAt(starts, keyAt), end: positionAt(starts, valueEnd(text, valueAt)) } };
  }
  return null;
}

const inside = (b, offset) => offset >= b.start && offset < b.end;

/** Locked blocks against each open doc's last saved text: opened and saved remember it, closed forgets; diagnostics, actions and guard answer for the current text. */
export function lockedBlocks() {
  const saved = new Map();
  // Each block locked in the saved text whose current text differs: { now, was, wasText }.
  const edits = (uri, text) => {
    const before = saved.has(uri) ? blocksOf(saved.get(uri)) : null;
    const after = before && text !== saved.get(uri) ? blocksOf(text) : null;
    if (!after) return [];
    const same = new Set(after.out.map((b) => JSON.stringify(b.block)));
    const out = [];
    for (const was of before.out) {
      if (!was.locked || same.has(JSON.stringify(was.block))) continue;
      const now = typeof was.block.id === 'string' ? after.out.find((b) => b.block.id === was.block.id) : after.out.find((b) => b.path === was.path);
      if (now) out.push({ now, wasText: saved.get(uri).slice(was.start, was.end) });
    }
    return out;
  };
  const diagnostic = (text, starts, x) => ({
    range: { start: positionAt(starts, x.now.start), end: positionAt(starts, x.now.end) },
    severity: WARNING,
    source: 'portable-doc',
    code: 'locked-edit',
    message: 'This block is locked, and its text differs from the saved doc. Revert block puts the saved text back.',
  });
  return {
    opened: (uri, text) => saved.set(uri, text),
    saved: (uri, text) => saved.set(uri, text),
    closed: (uri) => saved.delete(uri),
    diagnostics(uri, text) {
      const starts = lineStarts(text);
      return edits(uri, text).map((x) => diagnostic(text, starts, x));
    },
    /** Revert block for the edited locked block under the request's range start. */
    actions(uri, text, params) {
      const starts = lineStarts(text);
      const offset = offsetAt(text, starts, params.range?.start);
      return edits(uri, text)
        .filter((x) => inside(x.now, offset))
        .map((x) => ({ title: REVERT, kind: 'quickfix', isPreferred: true, diagnostics: [diagnostic(text, starts, x)], edit: { changes: { [uri]: [{ range: { start: positionAt(starts, x.now.start), end: positionAt(starts, x.now.end) }, newText: x.wasText }] } } }));
    },
    /** `actions` without those that rewrite content when the request's range starts inside a locked block (locked now, or in the saved text): source actions and Revert block stay. */
    guard(uri, text, params, actions) {
      const found = blocksOf(text);
      if (!found) return actions;
      const offset = offsetAt(text, lineStarts(text), params.range?.start);
      const locked = found.out.some((b) => b.locked && inside(b, offset)) || edits(uri, text).some((x) => inside(x.now, offset));
      return locked ? actions.filter((a) => a.title === REVERT || (typeof a.kind === 'string' && a.kind.startsWith('source'))) : actions;
    },
  };
}
