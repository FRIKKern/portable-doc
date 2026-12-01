// SPDX-License-Identifier: Apache-2.0
// The diff tool's reply, and apply_ops' diff: the changes portable-doc diff --json gives
// between two docs, with or without their block ids (diff --ignore-ids).

import { asDoc, diffDocs, withoutIds } from '../cli/diff-core.js';
import { blockId } from '../cli/diff-shared.js';

/**
 * { same, summary, changes } between docs a and b (objects with a blocks array, or blocks arrays).
 * With ignoreIds, blocks match and compare with every id left out, nested ones too, so a doc whose
 * ids were filled again gives same: true; each change still names its block's id from the doc sent:
 * a removed block's from a, any other's from b.
 */
export function diffReply(a, b, ignoreIds = false) {
  const sides = [asDoc(a), asDoc(b)];
  if (!ignoreIds) {
    const { equal, summary, changes } = diffDocs(sides[0], sides[1]);
    return { same: equal, summary, changes };
  }
  const { equal, summary, changes } = diffDocs(withoutIds(sides[0]), withoutIds(sides[1]));
  for (const c of changes) if (c.kind !== 'doc') c.id = c.to === null ? blockId(sides[0].blocks[c.from]) : blockId(sides[1].blocks[c.to]);
  return { same: equal, summary, changes };
}
