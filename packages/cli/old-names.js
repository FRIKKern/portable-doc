// SPDX-License-Identifier: Apache-2.0
// The old names upgrade renames, from the alias table: { owner, from, to, reason }, by owner then old name.

import { TABLE } from '../text/alias-table.js';

const split = (key) => [key.slice(0, key.lastIndexOf('.')), key.slice(key.lastIndexOf('.') + 1)];
const byOwner = (a, b) => (a.owner < b.owner ? -1 : a.owner > b.owner ? 1 : a.from < b.from ? -1 : a.from > b.from ? 1 : 0);

/** Each old name upgrade moves to its current name, with the reason for the rename. */
export function oldNames() {
  return Object.entries(TABLE.aliases)
    .map(([key, row]) => {
      const [owner, from] = split(key);
      return { owner, from, to: split(row.to)[1], reason: row.reason };
    })
    .sort(byOwner);
}

/** One line per old name: `owner.old -> current: reason`. */
export const oldNamesText = () => oldNames().map((r) => `${r.owner}.${r.from} -> ${r.to}: ${r.reason}\n`).join('');
