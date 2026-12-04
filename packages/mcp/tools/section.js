// SPDX-License-Identifier: Apache-2.0
// The section MCP tool. tools.js lists this file as the tool section, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { missed, section } from '../../cli/doc-section.js';
import { FORMAT, FORMAT_ABOUT, docWith, formatOf, written } from '../text-format.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 130;
export const help = 'read one heading and the blocks under it';
export const flow = 'a top-level heading to the next one of its level or higher ─► { blocks, from, to, next }';
export const readme = '| `section` | `doc`, `id` (a top-level heading\'s id, its JSON pointer `/blocks/<n>`, or, when no block id equals it, its anchor in a page link such as `install` or `#install`, as `render` with heading ids and `outline --markdown` write it); optional `format`, any text format `render` takes (`latex`, `asciidoc`, `markdown`, …) | `{ blocks, from, to, next }`: the heading and each block after it up to the next heading of the same or a higher level (`h1` to `h6` count by their level), `from` the heading\'s top-level index and `to` the index after the last block, as `slice` takes them, so a doc too big for one reply is read a section at a time; `next` the id of the heading that follows (its `/blocks/<n>` when it has none), or `null` at the end of the doc; `headings` each heading inside it after its own, nested ones too, as `outline` lists them (`{ level, text, path, id }`, `path` a pointer into the doc), so a subsection is read next by its `path`, `[]` when there is none; an `id` that names no top-level heading (a paragraph, a nested heading, a pointer past the end) is `InvalidParams` naming it; with `format` the reply adds `text`, the section written as a doc of its own as `render` with `section` and that format writes it, and a file format such as `docx` is `InvalidParams` naming `render` |';

export const schema = {
  annotations: LOCAL,
  description:
    'Read one section of a PortableDoc: a top-level heading and each block after it up to the next heading of the same or a higher level (h1 to h6 count by their level), so a doc too big for one reply is read and edited a section at a time. ' +
    'id is the heading block\'s id, its JSON pointer /blocks/<n> as find gives it, or its anchor in a page link such as install or #install (as render with headingIds and outline --markdown write it), when no block id equals it. ' +
    'Gives { blocks, from, to, next }: from is the heading\'s top-level index and to the index after the last block, as slice takes them; next is the id of the heading that follows (its /blocks/<n> when it has none), or null at the end, to read the doc section after section. ' +
    'An id that names no top-level heading is InvalidParams. ' +
    `With ${FORMAT_ABOUT}`,
  inputSchema: {
    type: 'object',
    properties: { doc: DOC, id: { type: 'string', minLength: 1, description: "A top-level heading's id, or its JSON pointer such as /blocks/3" }, format: FORMAT },
    required: ['doc', 'id'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  if (typeof args.id !== 'string' || args.id === '') throw bad('id must be a heading id or a JSON pointer such as /blocks/3');
  const format = formatOf(args);
  const got = section(Array.isArray(args.doc) ? args.doc : args.doc.blocks, args.id);
  if (!got.ok) throw bad(missed(args.id, got.type));
  if (format === undefined) return result(got.value, false, 'section');
  return written(docWith(args.doc, got.value.blocks), format).then((w) => (w.ok ? result({ ...got.value, text: w.text }, false, 'section') : result(w.value, true, 'section')));
}
