// SPDX-License-Identifier: Apache-2.0
// The import_markdown MCP tool. tools.js lists this file as the tool import_markdown, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { readMarkdown } from '@portable-doc/text';
import { withIds } from '../../cli/import-ids.js';
import { LOCAL, bad, result } from '../tool-kit.js';

export const order = 100;
export const help = 'turn Markdown into a doc, with notices';
export const flow = '@portable-doc/text readMarkdown ─► { doc: { title?, meta?, blocks }, notices }';
export const readme = '| `import_markdown` | `markdown` (a string), optional `ids` (default `false`: `true` gives every block an id, as `portable-doc import --ids`) | `{ doc: { title?, meta?, blocks }, notices }`, the same import as `portable-doc import`: a doc `validate` accepts, its title and meta from plain front matter, and one notice `{ code, path, line, lines?, fix? }` for each thing the import kept or changed (such as `fence_not_json` for a `portabledoc` fence that is not JSON); a `markdown` that is not a string is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    "Turn GFM Markdown into a PortableDoc, as portable-doc import does, with @portable-doc/text readMarkdown. Gives { doc: { title?, meta?, blocks }, notices }: a doc that validate accepts, its title and meta from plain front matter, and one notice { code, path, line, lines?, fix? } for each thing the import kept or changed, such as a portabledoc fence kept as code. Draft in Markdown, then validate, apply_ops and render the doc. " +
    'ids: true gives every block an id as portable-doc import --ids does (a heading a slug of its text), one id_added notice { code, path, id } each.',
  inputSchema: {
    type: 'object',
    properties: {
      markdown: { type: 'string', description: 'The Markdown text' },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, nested ones too, as portable-doc import --ids' },
    },
    required: ['markdown'],
    additionalProperties: false,
  },
};

export function handler(args) {
  if (typeof args.markdown !== 'string') throw bad('markdown must be a string');
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  const { blocks, notices, front } = readMarkdown(args.markdown);
  // Front matter as portable-doc import takes it: title and meta on the doc, else a notice.
  if (front && !front.keys) notices.unshift({ code: 'front_matter_kept', path: '/blocks/0', line: 1, lines: front.lines, fix: 'write each key as key: plain text' });
  const { title, ...meta } = front?.keys ?? {};
  const doc = { ...(title === undefined ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}), blocks };
  if (args.ids) withIds(doc, notices);
  return result({ doc, notices }, false, 'import_markdown');
}
