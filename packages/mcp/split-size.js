// SPDX-License-Identifier: Apache-2.0
// The split tool's max_words and max_minutes: the doc's sections grouped into parts under a word
// budget, as portable-doc split --max-words cuts them, with packages/cli/split-size.js's grouping.

import path from 'node:path';
import { partFiles } from '../cli/commands/split.js';
import { WORDS_A_MINUTE } from '../cli/doc-stats.js';
import { indexDoc } from '../cli/split-index.js';
import { relinkParts } from '../cli/split-links.js';
import { sizedParts } from '../cli/split-size.js';
import { bad } from './tool-kit.js';

export const MIN_WORDS = 50;
const MAX = 999999999;

/** `schema` (the split tool's) with max_words and max_minutes added, and a sentence on them. */
export function withSize(schema) {
  const { inputSchema } = schema;
  return {
    ...schema,
    description:
      `${schema.description} max_words (from ${MIN_WORDS}) or max_minutes (at ${WORDS_A_MINUTE} words a minute) group consecutive sections into parts as large as fit in the budget, as portable-doc split --max-words and --max-minutes do; ` +
      'a section over it is cut at its subheadings, one with none is kept whole and named in warnings; both given, the smaller holds; the reply then has warnings, a list, empty when every part fits.',
    inputSchema: {
      ...inputSchema,
      properties: {
        ...inputSchema.properties,
        max_words: { type: 'integer', minimum: MIN_WORDS, maximum: MAX, description: `group sections into parts of at most this many words, from ${MIN_WORDS}, as portable-doc split --max-words` },
        max_minutes: { type: 'integer', minimum: 1, maximum: MAX, description: `the same at this many minutes of reading (${WORDS_A_MINUTE} words a minute), as portable-doc split --max-minutes` },
      },
    },
  };
}

/** The word budget `args` give, the smaller when both do, or null with neither. */
export function budgetOf(args) {
  let budget = null;
  for (const [key, min, per] of [['max_words', MIN_WORDS, 1], ['max_minutes', 1, WORDS_A_MINUTE]]) {
    if (!Object.hasOwn(args, key)) continue;
    const n = args[key];
    if (!(Number.isInteger(n) && n >= min && n <= MAX)) throw bad(`${key} must be a whole number from ${min} to ${MAX}`);
    if (budget === null || n * per < budget) budget = n * per;
  }
  return budget;
}

/** The split reply for checked `args` under `budget` words: { parts: [{ name, title, doc }], warnings, index? }. */
export function sizedReply(args, budget) {
  for (const key of ['keep_links', 'index']) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  const level = Object.hasOwn(args, 'level') ? args.level : 2;
  if (!(Number.isInteger(level) && level >= 1 && level <= 6)) throw bad('level must be a whole number from 1 to 6');
  // A copy: relinkParts rewrites the parts' links in place, and finds each target by its block.
  const doc = structuredClone(Array.isArray(args.doc) ? { blocks: args.doc } : args.doc);
  if (!doc.blocks.length) throw bad('the doc has no blocks to split');
  const sized = sizedParts(doc.blocks, level, budget);
  const warnings = sized.over.map((o) => `${o.heading === null ? 'the intro' : JSON.stringify(o.heading)} has ${o.words} words, over the ${budget}-word budget, and no subheading to cut at; kept whole as one part`);
  const out = partFiles(doc, level, '', sized.parts);
  if (args.keep_links !== true) relinkParts(doc.blocks, out);
  const parts = out.map((o) => ({ name: path.basename(o.file), title: typeof o.doc.title === 'string' ? o.doc.title : null, doc: o.doc }));
  if (args.index !== true) return { parts, warnings };
  return { parts, warnings, index: indexDoc(typeof doc.title === 'string' ? doc.title.trim() : '', out) };
}
