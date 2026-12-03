// SPDX-License-Identifier: Apache-2.0
// The outline MCP tool. tools.js lists this file as the tool outline, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { outline, pick, toc } from '../../cli/commands/outline.js';
import { checkDocs } from '../links-fix.js';
import { MAX_OUTLINE_DOCS, outlineDocs } from '../outline-docs.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 90;
export const help = 'list the headings with their levels and block paths';
export const flow = 'packages/cli/commands/outline.js outline ─► { headings: [{ level, text, path, id }] }';
export const readme = '| `outline` | `doc`, optional `anchors` (default `false`: `true` adds each heading\'s `anchor`) | `{ headings: [{ level, text, path, id }] }`, the list `portable-doc outline --json` prints: every heading, nested ones too (in a section, a callout\'s body, a tab), in document order, `level` 1 to 6, `text` its plain text, `path` its JSON pointer and `id` its block id or `null`, so an agent finds the section to read with `section` or edit with `apply_ops` without reading the whole doc; a doc without headings gives `{ headings: [] }`; a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    "List the headings of a PortableDoc, nested ones too (in a section, a callout's body, a tab), as portable-doc outline --json does, so the section to read or edit is found without reading the whole doc. " +
    'Gives { headings: [{ level, text, path, id }] } in document order: level 1 to 6, text the heading\'s plain text, path its JSON pointer such as /blocks/5/slots/body/0, id its block id or null. ' +
    'A doc without headings gives { headings: [] }. Read a top-level one with section, or edit any with apply_ops. ' +
    'anchors: true adds each heading\'s anchor, as portable-doc outline --anchors --json: install for the link #install, the key get and render section take. ' +
    `Send docs, 1 to ${MAX_OUTLINE_DOCS} { name, doc } entries named by relative .json paths such as guide/setup.json, instead of doc to outline a set at once, as portable-doc outline <folder> does: { docs: [{ name, title, headings }] } sorted by name, title the doc's title or its file name. ` +
    'markdown: true gives { markdown } instead, the contents list portable-doc outline --markdown prints: for docs one nested list, each doc a link to its page (name with .json swapped for .html) and its headings beneath, each a link to page#anchor.',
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
        description: 'Instead of doc: the docs to outline together, each under its name',
      },
      anchors: { type: 'boolean', default: false, description: "true adds anchor, each heading's page anchor such as install (the link #install)" },
      markdown: { type: 'boolean', default: false, description: 'true gives { markdown }, a contents list of links to the headings, instead of the headings' },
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
  if (many) {
    checkDocs(args.docs, (doc, name) => checkDoc(doc, size, name), MAX_OUTLINE_DOCS);
    return result(outlineDocs(args.docs, { anchors: args.anchors === true, markdown: args.markdown === true }), false, 'outline');
  }
  checkDoc(args.doc, size);
  if (args.markdown === true) {
    const picked = pick(outline(Array.isArray(args.doc) ? args.doc : args.doc.blocks));
    return result({ markdown: picked.headings.length ? toc(picked.headings, picked.ids) : '' }, false, 'outline');
  }
  const headings = outline(Array.isArray(args.doc) ? args.doc : args.doc.blocks);
  return result({ headings: args.anchors ? pick(headings, { anchors: true }).headings : headings }, false, 'outline');
}
