// SPDX-License-Identifier: Apache-2.0
// The stats MCP tool. tools.js lists this file as the tool stats, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { BUDGET_KEYS } from '../../cli/budget.js';
import { budgetOf, checkBudget } from '../stats-budget.js';
import { statsReply } from '../stats-sections.js';
import { DOC, LOCAL, checkDoc, result } from '../tool-kit.js';

export const order = 160;
export const help = 'count a doc\'s blocks, words, headings, links and reading time';
export const flow = 'packages/cli/commands/stats.js stats ─► { blocks, types, words, headings, links, images, minutes }';
export const readme = '| `stats` | `doc`, `sections` (optional, default `false`), `readability` (optional, default `false`), `budget` (optional: `docWords`, `docMinutes`, `sectionWords`, `sectionMinutes`) | `{ blocks, types, words, headings, links, images, minutes }`, what `portable-doc stats --json` prints for one doc without its `file`: `blocks` every block, nested ones too (in a section, a callout\'s body, a tab), `types` the count of each block type sorted by name, `words` the words in its plain text, `headings`, `links` and `images` their counts, and `minutes` a reading time at 230 words a minute, rounded up, so an agent knows how big a doc is before it edits or summarises it; a doc with no blocks gives zeros; with `sections: true` it also gives `sections: [{ heading, id, path, words, minutes, blocks }]`, one per top-level section in document order as `portable-doc stats --sections` counts them, `heading` its plain text (`null` for the blocks before the first heading), `id` the heading\'s block id or `null`, and `path` its JSON pointer, which `section` takes as it is, so an agent sees which parts of a long doc are big and reads only those; with `readability: true` the doc, and with `sections: true` each section, also gets `readability: { sentences, averageWords, longest: { words, path }, score, scale }`, the numbers `portable-doc stats --readability` prints for its prose (code, tables, terminals and headings left out): `longest.path` the JSON pointer of the block holding the longest sentence, which `get` and `apply_ops` take, `scale` `\'flesch\'` (higher is easier) for an English `meta.lang` or none and `\'lix\'` (lower is easier) for any other, and `score` and `longest.path` `null` with no sentence, so an agent asked to make a doc easier to read measures it before and after; with `budget` (`docWords`, `docMinutes`, `sectionWords`, `sectionMinutes`, each optional, as `portable-doc.json`\'s budget) it also gives `budget: { words, minutes, over }`, the doc\'s use of each limit in whole percents rounded down as `portable-doc stats` shows them (`null` where a limit is unset), and `over` the paths `check` fails on that budget, `""` for the whole doc and a section\'s `path` for each section over its limit, and with `sections: true` each section also gets `budget: { words, minutes }`, so an agent asked to shorten a doc trims the section over its budget; a `sections` or `readability` that is not `true` or `false`, a `budget` with an unknown key (the error names the budget keys) or a limit that is not a whole number from 1, or a `doc` that is not a doc, is `InvalidParams` |';

// What each budget key limits, as portable-doc.json's budget reads it.
const BUDGET_ABOUT = {
  docWords: 'the most words in the whole doc',
  docMinutes: 'the most reading minutes for the whole doc',
  sectionWords: 'the most words in each top-level section',
  sectionMinutes: 'the most reading minutes for each top-level section',
};

export const schema = {
  annotations: LOCAL,
  description:
    'Count how big a PortableDoc is, as portable-doc stats --json does, before editing or summarising it. ' +
    'Gives { blocks, types, words, headings, links, images, minutes }: blocks counts every block, nested ones too, types the blocks of each type sorted by name, ' +
    'words the words of its plain text, headings, links and images their counts, and minutes a reading time at 230 words a minute, rounded up. ' +
    'A doc with no blocks gives zeros. A large doc is read a part at a time with section. ' +
    'With sections: true it also gives sections: [{ heading, id, path, words, minutes, blocks }], as portable-doc stats --sections counts them: each top-level section in order, heading null for the blocks before the first heading, id the heading\'s block id or null, path the JSON pointer section takes. ' +
    "With readability: true it also gives readability: { sentences, averageWords, longest: { words, path }, score, scale }, as portable-doc stats --readability scores the prose (code, tables, terminals and headings left out), on the doc and, with sections: true, on each section: " +
    "longest.path the JSON pointer of the block holding the longest sentence, which get and apply_ops take; scale 'flesch' (reading ease, higher is easier) for an English meta.lang or none, else 'lix' (lower is easier); score and longest.path are null with no sentence. Measure before and after an edit meant to make a doc easier to read. " +
    "With budget, the limits portable-doc.json's budget sets ({ docWords, docMinutes, sectionWords, sectionMinutes }, each optional), it also gives budget: { words, minutes, over }: " +
    "the doc's use of each limit in whole percents rounded down, as portable-doc stats shows them (null where a limit is unset), and over the paths the check tool fails on that budget, \"\" for the whole doc and a section's path for each section over its limit; " +
    "with sections: true each section also gets budget: { words, minutes }. To shorten a doc, trim the sections in over first.",
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      sections: { type: 'boolean', default: false, description: 'true adds the words, minutes and blocks of each top-level section, with its path for section' },
      readability: { type: 'boolean', default: false, description: 'true adds the sentences, words a sentence, longest sentence and reading ease score of the doc and of each section' },
      budget: {
        type: 'object',
        properties: Object.fromEntries(BUDGET_KEYS.map((k) => [k, { type: 'integer', minimum: 1, description: BUDGET_ABOUT[k] }])),
        additionalProperties: false,
        description: 'size limits, as portable-doc.json budget: adds the percent of each limit the doc and each top-level section use, and the paths over it',
      },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

// With budget, the doc's percents and the paths over it, and each section's percents beside its counts.
function withBudget(args) {
  const reply = statsReply(args);
  if (!Object.hasOwn(args, 'budget')) return reply;
  checkBudget(args.budget);
  const use = budgetOf(args.doc, args.budget);
  reply.budget = { words: use.words, minutes: use.minutes, over: use.over };
  if (reply.sections) reply.sections = reply.sections.map((s) => ({ ...s, budget: use.sections.get(s.path) ?? { words: null, minutes: null } }));
  return reply;
}

export const handler = (args, size) => (checkDoc(args.doc, size), result(withBudget(args), false, 'stats'));
