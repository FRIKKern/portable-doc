// SPDX-License-Identifier: Apache-2.0
// The outline MCP tool. tools.js lists this file as the tool outline, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { outline, pick, toc } from '../../cli/commands/outline.js';
import { MAX_OUTLINE_DOCS, outlineSets } from '../outline-sets.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 90;
export const help = 'list the headings with their levels and block paths';
export const flow = 'packages/cli/commands/outline.js outline ─► { headings: [{ level, text, path, id }] }';
export const readme = '| `outline` | `doc`, or `docs` (1 to 200 `{ name, doc }`, names relative file names such as `guide/setup.json`), optional `anchors` (default `false`: `true` adds each heading\'s `anchor`), optional `markdown` (default `false`) | `{ headings: [{ level, text, path, id }] }`, the list `portable-doc outline --json` prints: every heading, nested ones too (in a section, a callout\'s body, a tab), in document order, `level` 1 to 6, `text` its plain text, `path` its JSON pointer and `id` its block id or `null`, so an agent finds the section to read with `section` or edit with `apply_ops` without reading the whole doc; a doc without headings gives `{ headings: [] }`; `docs` gives `{ docs: [{ name, title, headings }] }` sorted by name, `title` the doc\'s title or its name without `.json`, as `portable-doc outline <folder>` lists a folder holding those docs under those names; `markdown: true` gives `{ markdown }`, the contents list `outline --markdown` prints (for `docs`, the one `outline <folder> --markdown` writes, each doc a link to its page such as `guide/setup.html` with its headings beneath), so an agent sees a handbook\'s shape in one call; `doc` and `docs` together, `anchors` with `markdown`, or a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    "List the headings of a PortableDoc, nested ones too (in a section, a callout's body, a tab), as portable-doc outline --json does, so the section to read or edit is found without reading the whole doc. " +
    'Gives { headings: [{ level, text, path, id }] } in document order: level 1 to 6, text the heading\'s plain text, path its JSON pointer such as /blocks/5/slots/body/0, id its block id or null. ' +
    'A doc without headings gives { headings: [] }. Read a top-level one with section, or edit any with apply_ops. ' +
    'anchors: true adds each heading\'s anchor, as portable-doc outline --anchors --json: install for the link #install, the key get and render section take. ' +
    `Send docs, 1 to ${MAX_OUTLINE_DOCS} { name, doc } entries named by relative file names such as guide/setup.json, instead of doc to see a set of notes in one call: it gives { docs: [{ name, title, headings }] } sorted by name, title the doc's title or its name without .json, as portable-doc outline <folder> lists a folder holding those docs under those names; anchors applies to each doc. ` +
    'markdown: true gives { markdown } instead, as portable-doc outline --markdown prints: for doc its table of contents (\'\' without headings), for docs one contents list, each doc a link to its page by title (guide/setup.json: guide/setup.html) with its headings linked beneath; it does not go with anchors. doc and docs together is InvalidParams.',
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
          properties: { name: { type: 'string', minLength: 1, description: "The doc's relative file name, such as guide/setup.json; its page link and fallback title come from it" }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'Instead of doc: the docs to outline together, as outline <folder> does',
      },
      anchors: { type: 'boolean', default: false, description: "true adds anchor, each heading's page anchor such as install (the link #install)" },
      markdown: { type: 'boolean', default: false, description: 'true gives { markdown }, a contents list of links, as outline --markdown prints' },
    },
    required: [],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const [one, many] = [Object.hasOwn(args, 'doc'), Object.hasOwn(args, 'docs')];
  if (one && many) throw bad('doc and docs cannot be used together: send one doc, or the docs as { name, doc } entries');
  if (!one && !many) throw bad('outline needs doc, or docs');
  for (const key of ['anchors', 'markdown']) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  if (args.anchors === true && args.markdown === true) throw bad('markdown already links each anchor; give anchors or markdown, not both');
  if (many) return result(outlineSets(args.docs, size, { anchors: args.anchors === true, markdown: args.markdown === true }), false, 'outline');
  checkDoc(args.doc, size);
  const headings = outline(Array.isArray(args.doc) ? args.doc : args.doc.blocks);
  if (args.markdown === true) return result({ markdown: headings.length ? toc(headings) : '' }, false, 'outline');
  return result({ headings: args.anchors ? pick(headings, { anchors: true }).headings : headings }, false, 'outline');
}
