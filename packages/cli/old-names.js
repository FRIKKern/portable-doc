// SPDX-License-Identifier: Apache-2.0
// The old-to-current name table `upgrade --names` prints: one row per old name in the alias table
// (packages/text/alias-table.js), the names upgrade folds, sorted by owner and then old name.

import { TABLE } from '../text/alias-table.js';

const split = (key) => [key.slice(0, key.lastIndexOf('.')), key.slice(key.lastIndexOf('.') + 1)];
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Each old name: { owner, from, to, reason }, `owner` a block type, an item path or "inline:<type>". */
export function oldNames() {
  return Object.entries(TABLE.aliases)
    .map(([key, row]) => {
      const [owner, from] = split(key);
      return { owner, from, to: split(row.to)[1], reason: row.reason };
    })
    .sort((a, b) => byName(a.owner, b.owner) || byName(a.from, b.from));
}

/** One line per old name: `<owner>.<old> -> <current>: <reason>`. */
export const oldNameLines = () => oldNames().map((r) => `${r.owner}.${r.from} -> ${r.to}: ${r.reason}\n`).join('');
