// SPDX-License-Identifier: Apache-2.0
// The format MCP tool. tools.js lists this file as the tool format, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { canonical } from '../../cli/canonical.js';
import { shiftHeadings } from '../../cli/format-headings.js';
import { metaSortLevel, sortSections } from '../../cli/format-sections.js';
import { laidWith } from '../../cli/format-indent.js';
import { jsonSafe, jsonText } from '../../cli/shared.js';
import { MAX_OUTLINE_DOCS, named } from '../outline-sets.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 360;
export const help = "lay a doc's JSON out as portable-doc format writes it, type and id first in every block";
export const flow = 'packages/cli/canonical.js + format-indent.js ─► { text, changed }';
export const readme = "| `format` | `doc`, or `docs`, optional `canonical` (default `true`), optional `indent` (0 to 8 spaces, default 2), optional `headings` (1 to 6) | `{ text, changed }`: `text` what `portable-doc format --canonical` writes for the doc (without `canonical`, `format`): two-space indent, a final newline, each block's `type` and `id` first, nested blocks too, and the envelope's `title`, `meta` and `blocks` first; only key order and layout change, never a value; `indent` 4 is `format --indent 4`, 0 one compact line; `changed` whether `text` differs from `JSON.stringify(doc, null, 2)` with its final newline; `headings` (1 to 6) also shifts every heading so the doc's highest sits at that level and closes any jump, as `format --headings` does, ids, text and order kept, and adds `doc`, the shifted doc; `sort_sections` (1 to 6) also puts the top-level sections at that heading level in order by their heading's words in the doc's `meta.lang`, within each parent section, each with every block under it, as `format --sort-sections` does, ids kept, and adds `doc`, the sorted doc (a doc's own `meta.sortSections` does the same unasked); `docs` (1 to 200 `{ name, doc }`, names relative file names such as `guide/setup.json`) instead of `doc` gives `{ docs: [{ name, text, changed }] }` sorted by name, each as `doc` alone gives it (with `doc` too under `headings`); `doc` and `docs` together, a `canonical` that is not a boolean, an `indent` that is not a whole number from 0 to 8, a `headings` or `sort_sections` that is not one from 1 to 6, or a `meta.sortSections` that is not, is `InvalidParams` |";

export const schema = {
  annotations: LOCAL,
  description:
    "Lay a PortableDoc's JSON out as portable-doc format --canonical writes it, so JSON written by hand reads the same as a formatted file: two-space indent, a final newline, each block's type and id first (nested blocks too, inline nodes untouched), the envelope's title, meta and blocks first. Only key order and layout change, never a value. " +
    'Gives { text, changed }: text the laid-out JSON, changed whether it differs from JSON.stringify(doc, null, 2) with a final newline. canonical false keeps the keys in their order, as format without --canonical. indent sets the spaces per level (4 is format --indent 4); 0 gives one compact line. ' +
    "headings (1 to 6) evens out a doc gathered from several sources, as format --headings does: every heading is shifted so the doc's highest sits at that level (none past 6) and any jump closed, ids, text and order kept, and the reply adds doc, the shifted doc. " +
    "sort_sections (1 to 6) keeps a glossary or FAQ in order, as format --sort-sections does: within each parent section the top-level sections at that heading level are put in order by their heading's words in the doc's meta.lang (numbers by value, case ignored), each with every block under it, ids kept, and the reply adds doc, the sorted doc; a doc's own meta.sortSections does the same unasked. " +
    `Send docs, 1 to ${MAX_OUTLINE_DOCS} { name, doc } entries named by relative file names such as guide/setup.json, instead of doc to format a set in one call: { docs: [{ name, text, changed }] } sorted by name (with doc under headings). doc and docs together is InvalidParams.`,
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_OUTLINE_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: "The doc's relative file name, such as guide/setup.json" }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'Instead of doc: the docs to format, each as doc alone would be',
      },
      canonical: { type: 'boolean', default: true, description: "each block's type and id first, the envelope's title, meta and blocks first (default true)" },
      indent: { type: 'integer', minimum: 0, maximum: 8, default: 2, description: 'spaces per level, 2 by default; 0 is one compact line' },
      headings: { type: 'integer', minimum: 1, maximum: 6, description: "shift every heading so the doc's highest sits at this level, closing jumps, as format --headings does; the reply adds doc" },
      sort_sections: { type: 'integer', minimum: 1, maximum: 6, description: "put the top-level sections at this heading level in order by their heading's words, as format --sort-sections does; the reply adds doc" },
    },
    required: [],
    additionalProperties: false,
  },
};

/** One doc laid out: { text, changed }, and with `top` its headings shifted, with `sort` (or its meta.sortSections) its sections sorted, as format does, plus that doc. */
function laidOut(given, keys, indent, top, sort) {
  // canonical() and shiftHeadings() change a doc in place, so they work on a copy; JSON.parse keeps a "__proto__" key an own key.
  const copy = JSON.parse(JSON.stringify(given));
  if (top !== undefined) shiftHeadings(Array.isArray(copy) ? { blocks: copy } : copy, top);
  let level;
  try {
    level = sort ?? metaSortLevel(copy);
  } catch (error) {
    throw bad(error.message);
  }
  if (level !== undefined) sortSections(copy, level);
  const doc = keys ? canonical(copy) : copy;
  const text = indent === 0 ? `${jsonSafe(JSON.stringify(doc))}\n` : laidWith(doc, ' '.repeat(indent));
  const out = { text, changed: text !== jsonText(given) };
  return top === undefined && level === undefined ? out : { ...out, doc };
}

export function handler(args, size) {
  const [one, many] = [Object.hasOwn(args, 'doc'), Object.hasOwn(args, 'docs')];
  if (one && many) throw bad('doc and docs cannot be used together: send one doc, or the docs as { name, doc } entries');
  if (!one && !many) throw bad('format needs doc, or docs');
  if (one) checkDoc(args.doc, size);
  const keys = Object.hasOwn(args, 'canonical') ? args.canonical : true;
  if (typeof keys !== 'boolean') throw bad(`canonical must be true or false, not ${JSON.stringify(keys)}`);
  const indent = Object.hasOwn(args, 'indent') ? args.indent : 2;
  if (!Number.isInteger(indent) || indent < 0 || indent > 8) throw bad(`indent must be a whole number from 0 to 8, not ${JSON.stringify(indent)}`);
  const top = args.headings;
  if (top !== undefined && (!Number.isInteger(top) || top < 1 || top > 6)) throw bad(`headings must be a whole number from 1 to 6, not ${JSON.stringify(top)}`);
  const sort = args.sort_sections;
  if (sort !== undefined && (!Number.isInteger(sort) || sort < 1 || sort > 6)) throw bad(`sort_sections must be a whole number from 1 to 6, not ${JSON.stringify(sort)}`);
  if (many) return result({ docs: named(args.docs, size).map(({ name, doc }) => ({ name, ...laidOut(doc, keys, indent, top, sort) })) }, false, 'format');
  return result(laidOut(args.doc, keys, indent, top, sort), false, 'format');
}
