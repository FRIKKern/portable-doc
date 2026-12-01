// SPDX-License-Identifier: Apache-2.0
// `upgrade --names`: each old name upgrade moves, with its current name and why, from the alias table.

import { aliasTable } from '@portable-doc/text';
import { UsageError, jsonText } from './shared.js';

const split = (key) => [key.slice(0, key.lastIndexOf('.')), key.slice(key.lastIndexOf('.') + 1)];

/** Each old name as { owner, from, to, reason }, sorted by owner, then old name. */
export function oldNames() {
  const rows = Object.entries(aliasTable().aliases).map(([key, { to, reason }]) => {
    const [owner, from] = split(key);
    return { owner, from, to: split(to)[1], reason };
  });
  return rows.sort((a, b) => (a.owner === b.owner ? (a.from < b.from ? -1 : 1) : a.owner < b.owner ? -1 : 1));
}

/** Prints the table, one `owner.old -> current: reason` line per old name, or as JSON with --json. */
export function printNames(files, opts, io) {
  if (files.length) throw new UsageError('--names prints the table of old names, so it takes no file');
  if (Object.keys(opts).some((k) => k !== 'names' && k !== 'json')) throw new UsageError('--names takes only --json');
  const rows = oldNames();
  io.stdout(opts.json ? jsonText(rows) : rows.map((r) => `${r.owner}.${r.from} -> ${r.to}: ${r.reason}\n`).join(''));
  return 0;
}
