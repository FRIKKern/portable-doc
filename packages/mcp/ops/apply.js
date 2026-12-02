import { closest } from '../../cli/shared.js';
import { lowerEditorOp } from './intents.js';
import { applyPatch, foldBatch } from './patch.js';
import { withDecodeMemo } from './persist.js';
import { get, refusal } from './terms.js';
import { treeAuthoredIds } from './tree.js';

export function applyOp(doc, op) {
  const lowered = lower(doc, op);
  return lowered.ok ? applyPatch(doc, lowered.value) : lowered;
}

// A block_not_found refusal also gives near: the id closest to its target (within two edits,
// nested blocks too) in the doc as it stood before the refused op, so one retry fixes the op.
// A target of one or two characters gets none: every short id is within two edits of it.
// A batch with insert-markdown or replace-section ops also gives imported: [{ index, op, ids, notices }], one per such op,
// ids the new top-level blocks' ids and notices the import's, their paths into the doc as that op left it.
export function applyOps(doc, ops) {
  let before = doc;
  let index = -1;
  const imported = [];
  const r = withDecodeMemo(() =>
    foldBatch(doc, ops, (current, op) => {
      index += 1;
      const lowered = lower((before = current), op);
      if (lowered.ok && lowered.imported) imported.push({ index, ...lowered.imported });
      return lowered;
    }),
  );
  if (r.ok) return imported.length ? { ...r, imported } : r;
  if (r.error?.code !== 'block_not_found' || typeof r.error.target !== 'string' || [...r.error.target].length < 3) return r;
  const blocks = Array.isArray(before) ? before : before?.blocks;
  const ids = Array.isArray(blocks) ? treeAuthoredIds(blocks).filter((id) => id !== r.error.target) : [];
  const near = closest(r.error.target, ids);
  return near === undefined ? r : { ...r, error: { ...r.error, near } };
}

function lower(doc, op) {
  const blocks = Array.isArray(doc) ? doc : doc?.blocks;
  if (!Array.isArray(blocks)) return { ok: false, error: refusal('invalid_doc', null, get(op, 'op')) };
  return lowerEditorOp(blocks, op);
}
