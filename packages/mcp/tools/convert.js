// SPDX-License-Identifier: Apache-2.0
// The convert MCP tool: text in any format the import tool reads, rendered in any format the render
// tool writes, in one call, as `portable-doc convert` does with files. It runs the import and render
// tools' own handlers, so it is no third path, and render runs with no BARKPARK_URL: nothing is fetched.
// tools.js lists this file as the tool convert; see tools.js.

import { formatNames } from '../../cli/formats.js';
import { measure } from '../limits.js';
import { LOCAL, bad, result } from '../tool-kit.js';
import * as importTool from './import.js';
import * as renderTool from './render.js';

const FROM = Object.keys(importTool.FORMATS);
const TO = formatNames({ mcp: true });
// The render arguments convert passes on: every one render takes but doc and format.
const RENDER = Object.fromEntries(Object.entries(renderTool.schema.inputSchema.properties).filter(([key]) => key !== 'doc' && key !== 'format'));

export const order = 258;
export const help = 'turn text in any format import reads into any format render writes, in one call; fetches nothing';
export const flow = "import's handler ─► the doc ─► render's handler, never BARKPARK_URL ─► render's reply and import's notices";
export const readme =
  `| \`convert\` | \`text\` (the file's text, or a notebook's JSON as an object), \`from\` (one of ${FROM.join(', ')}), \`to\` (one of ${TO.join(', ')}), optional \`ids\` (a boolean) and the options \`render\` takes for that format: ${Object.keys(RENDER).map((k) => `\`${k}\``).join(', ')} | ` +
  "what `render` gives for the doc `import` gives, as `portable-doc convert` writes it (a binary format as base64), with `notices`: import's notices, then render's; `images` when the import wrote any; nothing is fetched, not even with `BARKPARK_URL` set; another `from` or `to` is `InvalidParams` naming the formats |";

export const schema = {
  annotations: LOCAL,
  description:
    `Convert text from one format to another in one call, as portable-doc convert does with files: the import tool reads the text as from (${FROM.join(', ')}), then the render tool writes the doc as to (${TO.join(', ')}). ` +
    "Gives what render gives for that format (a binary format such as docx as base64 with its bytes), plus notices, the import's notices followed by any render gives, and images, each image the import wrote beside the doc as { name, mime, data }, when there are any. " +
    'The render options (mode, standalone, width, links, heading_offset, section, omit_types, callouts, body, name, man_section) apply as render takes them, each only for the formats render says. ids: true gives every block an id as import --ids. ' +
    'This tool never fetches anything: html is rendered locally even when BARKPARK_URL is set. For a notebook, text may be its JSON as an object.',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: ['string', 'object'], description: "The file's text, at most 16 MiB; for a notebook its JSON as text or as an object" },
      from: { type: 'string', enum: FROM, description: `What the text is: ${FROM.join(', ')}` },
      to: { type: 'string', enum: TO, description: `The format to write: ${TO.join(', ')}` },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, nested ones too, as portable-doc import --ids' },
      ...RENDER,
    },
    required: ['text', 'from', 'to'],
    additionalProperties: false,
  },
};

const valueOf = (reply) => reply.structuredContent ?? JSON.parse(reply.content[0].text);

export async function handler(args) {
  if (typeof args.from !== 'string' || !FROM.includes(args.from)) throw bad(`from must be one of ${FROM.join(', ')}; got ${JSON.stringify(String(args.from).slice(0, 40))}`);
  if (typeof args.to !== 'string' || !TO.includes(args.to)) throw bad(`to must be one of ${TO.join(', ')}; got ${JSON.stringify(String(args.to).slice(0, 40))}`);
  const options = Object.fromEntries(Object.keys(RENDER).filter((key) => Object.hasOwn(args, key)).map((key) => [key, args[key]]));
  const imported = importTool.handler({ text: args.text, format: args.from, ...(Object.hasOwn(args, 'ids') ? { ids: args.ids } : {}) });
  if (imported.isError) return imported;
  const { doc, notices, images } = valueOf(imported);
  const renderArgs = { doc, format: args.to, ...options };
  // No BARKPARK_URL: html too is rendered locally, so nothing is fetched.
  const rendered = await renderTool.handler(renderArgs, measure(renderArgs), {});
  const value = valueOf(rendered);
  const out = { ...value, notices: [...notices, ...(value.notices ?? [])], ...(images.length ? { images } : {}) };
  return result(out, rendered.isError === true, 'convert');
}
