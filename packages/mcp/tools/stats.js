// SPDX-License-Identifier: Apache-2.0
// The stats MCP tool. tools.js lists this file as the tool stats, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { BUDGET_KEYS } from '../../cli/budget.js';
import { budgetOf } from '../stats-budget.js';
import { statsReply } from '../stats-sections.js';
import { MAX_STATS_DOCS, statsSets } from '../stats-sets.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 160;
export const help = 'count a doc\'s blocks, words, headings, links and reading time';
export const flow = 'packages/cli/commands/stats.js stats ─► { blocks, types, words, headings, links, images, minutes }; docs: stats-sets.js, each doc so ─► { docs, total, top }';
export const readme = '| `stats` | `doc`, or `docs` (1 to 200 `{ name, doc }`, names relative file names such as `guide/setup.json`), optional `top` (with `docs`, a whole number from 1), `sections` (optional, default `false`), `readability` (optional, default `false`), `budget` (optional) | `{ blocks, types, words, headings, links, images, minutes }`, what `portable-doc stats --json` prints for one doc without its `file`: `blocks` every block, nested ones too (in a section, a callout\'s body, a tab), `types` the count of each block type sorted by name, `words` the words in its plain text, `headings`, `links` and `images` their counts, and `minutes` a reading time at 230 words a minute, rounded up, so an agent knows how big a doc is before it edits or summarises it; a doc with no blocks gives zeros; with `sections: true` it also gives `sections: [{ heading, id, path, words, minutes, blocks }]`, one per top-level section in document order as `portable-doc stats --sections` counts them, `heading` its plain text (`null` for the blocks before the first heading), `id` the heading\'s block id or `null`, and `path` its JSON pointer, which `section` takes as it is, so an agent sees which parts of a long doc are big and reads only those; with `readability: true` the doc, and with `sections: true` each section, also gets `readability: { sentences, averageWords, longest: { words, path }, score, scale }`, the numbers `portable-doc stats --readability` prints for its prose (code, tables, terminals and headings left out): `longest.path` the JSON pointer of the block holding the longest sentence, which `get` and `apply_ops` take, `scale` `\'flesch\'` (higher is easier) for an English `meta.lang` or none and `\'lix\'` (lower is easier) for any other, and `score` and `longest.path` `null` with no sentence, so an agent asked to make a doc easier to read measures it before and after; with `budget` (`docWords`, `docMinutes`, `sectionWords`, `sectionMinutes`, each optional, as portable-doc.json\'s budget) it also gives `budget: { words, minutes }`, the percent of each limit the doc uses (rounded down, `null` where unset) as `portable-doc stats` shows it, with `sections: true` each section\'s own `budget: { words, minutes }`, and `over`, the paths `check` fails (`\'\'` the whole doc, then each section\'s), so an agent asked to shorten a doc cuts the right section; `docs` gives `{ docs: [{ name, blocks, types, words, headings, links, images, minutes }], total }` sorted by name, what `portable-doc stats --json` prints for those docs written as files under those names (`name` for `file`), `total` their sum with `docs` their number, and `sections`, `readability` and `budget` apply to each doc as for one; with `top` N it also gives `top`, the N rows with the most words, most first (ties by name), as `stats --top N --json` ranks a folder, so an agent finds the biggest docs of a set in one call; `doc` and `docs` together, `top` without `docs` or not a whole number from 1, a `sections` or `readability` that is not `true` or `false`, a `budget` with an unknown key or a limit that is not a whole number from 1, or a `doc` that is not a doc, is `InvalidParams` |';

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
    "With budget, the limits portable-doc.json's budget sets ({ docWords, docMinutes, sectionWords, sectionMinutes }, each optional), it also gives budget: { words, minutes }, the percent of each limit the doc uses (rounded down, null where unset) as portable-doc stats shows it, " +
    "with sections: true each section's own budget: { words, minutes }, and over: the paths check fails, '' for the whole doc, then each section's path. Shorten the sections over first. " +
    `Send docs, 1 to ${MAX_STATS_DOCS} { name, doc } entries named by relative file names such as guide/setup.json, instead of doc to size up a set of notes in one call, as portable-doc stats <folder> --json does: it gives { docs: [{ name, blocks, types, words, headings, links, images, minutes }], total } sorted by name, total their sum with docs their number; sections, readability and budget apply to each doc as for one. ` +
    'With docs, top: N also gives top, the N docs with the most words, most first (ties by name), as portable-doc stats --top N --json ranks a folder. doc and docs together is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_STATS_DOCS,
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'the doc\'s file name, a relative path such as guide/setup.json' },
            doc: DOC,
          },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'Instead of doc: the docs to count together, as stats <folder> does',
      },
      top: { type: 'integer', minimum: 1, description: 'with docs, also give the N docs with the most words, most first, as stats --top N' },
      sections: { type: 'boolean', default: false, description: 'true adds the words, minutes and blocks of each top-level section, with its path for section' },
      readability: { type: 'boolean', default: false, description: 'true adds the sentences, words a sentence, longest sentence and reading ease score of the doc and of each section' },
      budget: {
        type: 'object',
        properties: Object.fromEntries(BUDGET_KEYS.map((k) => [k, { type: 'integer', minimum: 1, description: BUDGET_ABOUT[k] }])),
        additionalProperties: false,
        description: 'size limits, as portable-doc.json budget; adds the percent of each the doc and each section uses, and the paths over it',
      },
    },
    required: [],
    additionalProperties: false,
  },
};

// With budget, the doc's and each section's percents and the paths over it, counted as stats and check count them.
function withBudget(args) {
  const reply = statsReply(args);
  if (!Object.hasOwn(args, 'budget')) return reply;
  const use = budgetOf(args.doc, args.budget);
  const none = { words: null, minutes: null };
  if (reply.sections) reply.sections = reply.sections.map((s) => ({ ...s, budget: use.sections.get(s.path) ?? none }));
  return { ...reply, budget: use.budget, over: use.over };
}

export function handler(args, size) {
  const [one, many] = [Object.hasOwn(args, 'doc'), Object.hasOwn(args, 'docs')];
  if (one && many) throw bad('doc and docs cannot be used together: send one doc, or the docs as { name, doc } entries');
  if (!one && !many) throw bad('stats needs doc, or docs');
  if (many) return result(statsSets(args, size, withBudget), false, 'stats');
  if (Object.hasOwn(args, 'top')) throw bad('top goes with docs: it ranks a set of docs by their words');
  checkDoc(args.doc, size);
  return result(withBudget(args), false, 'stats');
}
