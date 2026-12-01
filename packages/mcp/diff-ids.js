// The diff tool's reply: two docs compared block by block, with ignoreIds their block ids left out,
// nested ones too, as portable-doc diff --ignore-ids does. Each change still names its block's id,
// taken from the doc sent: b's block for a change with a to, else a's.
import { asDoc, diffDocs, withoutIds } from '../cli/diff-core.js';
import { blockId } from '../cli/diff-shared.js';

export { asDoc, diffDocs };

/** { same, summary, changes } for two docs the caller already checked. */
export function diffReply(a, b, ignoreIds = false) {
  const sides = [asDoc(a), asDoc(b)];
  if (!ignoreIds) {
    const { equal, summary, changes } = diffDocs(...sides);
    return { same: equal, summary, changes };
  }
  const { equal, summary, changes } = diffDocs(...sides.map(withoutIds));
  const idOf = (c) => (c.to !== null ? blockId(sides[1].blocks[c.to]) : c.from !== null ? blockId(sides[0].blocks[c.from]) : null);
  return { same: equal, summary, changes: changes.map((c) => ({ ...c, id: idOf(c) })) };
}
