// SPDX-License-Identifier: Apache-2.0
// The stats tool on a list of { name, doc }: each doc's counts, the totals and, with top, the docs with the
// most words, by the code portable-doc stats <folder> --json runs (../cli/commands/stats.js). tools/stats.js
// takes the arguments and gives the reply for one doc.

import { longest, total } from '../cli/commands/stats.js';
import { MAX_OUTLINE_DOCS, named } from './outline-sets.js';
import { bad } from './tool-kit.js';

export const MAX_STATS_DOCS = MAX_OUTLINE_DOCS;

/**
 * { docs: [{ name, blocks, types, words, headings, links, images, minutes }], total } for a list of { name, doc },
 * sorted by name, what portable-doc stats --json prints for those docs written as files under those names (name for
 * its file); `one(args)` is the tool's reply for one doc, so sections, readability and budget apply to each doc. With
 * `top` N it also gives top, the N rows with the most words, most first (ties by name), as stats --top N --json does.
 */
export function statsSets(args, size, one) {
  const { docs, top, ...rest } = args;
  if (top !== undefined && !(Number.isInteger(top) && top >= 1)) throw bad(`top must be a whole number from 1, not ${JSON.stringify(top)}`);
  const rows = named(docs, size).map(({ name, doc }) => ({ name, ...one({ ...rest, doc }) }));
  const sum = total(rows);
  const reply = { docs: rows, total: { ...sum, types: { ...sum.types } } };
  if (top === undefined) return reply;
  return { ...reply, top: longest(rows.map((row) => ({ file: row.name, words: row.words, row })), top).map((x) => x.row) };
}
