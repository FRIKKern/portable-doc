// SPDX-License-Identifier: Apache-2.0
// The convert MCP tool: text in any format the import tool reads, rendered in any format the render
// tool writes, in one call, as portable-doc convert does. It runs the import and render tools' own
// handlers, so it is no third path. tools.js lists this file as the tool convert; see tools.js.
// Nothing is fetched: render runs with no Barkpark reader, so html is rendered locally too.

import { measure } from '../limits.js';
import { LOCAL, argumentText, bad, result } from '../tool-kit.js';
import { FORMATS as FROM, handler as importDoc, schema as importSchema } from './import.js';
import { handler as renderDoc, schema as renderSchema } from './render.js';

const FROM_NAMES = Object.keys(FROM);
const { doc: _, format: renderFormat, ...RENDER_OPTIONS } = renderSchema.inputSchema.properties;
const TO_NAMES = renderFormat.enum;

export const order = 258;
export const help = 'turn text in any format import reads into any format render writes, in one call; fetches nothing';
export const flow = 'the import tool\'s handler ─► the doc ─► the render tool\'s handler, never a fetch ─► { <the format\'s key>, notices, images? }';
export const readme =
  `| \`convert\` | \`text\` (as \`import\` takes it), \`from\` (one of ${FROM_NAMES.join(', ')}), \`to\` (one of ${TO_NAMES.join(', ')}), optional \`ids\`, and the options \`render\` takes for that format (\`mode\`, \`standalone\`, \`width\`, \`links\`, \`heading_offset\`, \`section\`, \`omit_types\`, \`callouts\`, \`body\`, \`name\`, \`man_section\`, \`read_back\`, \`vars\`) | ` +
  "what `render` gives for that format, such as `{ latex }`, or `{ docx, bytes }` with the file as base64, or `{ output, changed }` with `read_back: true`, plus `notices`: import's notices, then render's; `images`, the images import would write beside the doc, when there are any and the format is not `docx`; the same as `portable-doc convert` writes for the same file; nothing is fetched, html included; another `from` or `to` is `InvalidParams` naming the formats |";

export const schema = {
  annotations: LOCAL,
  description:
    `Convert text from one format to another in one call, as portable-doc convert does: the text is imported as the import tool imports it, then rendered as the render tool renders it, so the reply is what render gives for that format (such as { latex }, or { docx, bytes } with the Word file as base64) plus notices: the import's notices, then render's. from is what the text is (${FROM_NAMES.join(', ')}); to is the format to write (${TO_NAMES.join(', ')}). ` +
    "The options render takes pass through and hold to the same formats (mode for markdown, width for text, body for latex, name and man_section for man, read_back for a format import reads back, …); render's errors name to as format. images, when import writes any (a notebook's plots, a data: image) and to is not docx, are { name, mime, data } as the import tool gives them; save each beside the output. " +
    'This tool never fetches anything: no address in the text is requested, and html is rendered locally even where render would ask a Barkpark reader.',
  inputSchema: {
    type: 'object',
    properties: {
      text: importSchema.inputSchema.properties.text,
      from: { type: 'string', enum: FROM_NAMES, description: `What the text is, as the import tool's format: ${FROM_NAMES.join(', ')}` },
      to: { type: 'string', enum: TO_NAMES, description: `The format to write, as the render tool's format: ${TO_NAMES.join(', ')}` },
      ids: importSchema.inputSchema.properties.ids,
      ...RENDER_OPTIONS,
    },
    required: ['text', 'from', 'to'],
    additionalProperties: false,
  },
};

export async function handler(args) {
  if (typeof args.from !== 'string' || !FROM_NAMES.includes(args.from)) throw bad(`from must be one of ${FROM_NAMES.join(', ')}; got ${JSON.stringify(argumentText(args.from).slice(0, 40))}`);
  if (typeof args.to !== 'string' || !TO_NAMES.includes(args.to)) throw bad(`to must be one of ${TO_NAMES.join(', ')}; got ${JSON.stringify(argumentText(args.to).slice(0, 40))}`);
  const imported = importDoc({ text: args.text, format: args.from, ...(Object.hasOwn(args, 'ids') ? { ids: args.ids } : {}) });
  if (imported.isError) return imported;
  const { doc, notices, images } = JSON.parse(imported.content[0].text);
  const options = {};
  for (const key of Object.keys(RENDER_OPTIONS)) if (Object.hasOwn(args, key)) options[key] = args[key];
  const renderArgs = { doc, format: args.to, ...options };
  // No base: render never asks a Barkpark reader, so html is local and nothing is fetched.
  const rendered = await renderDoc(renderArgs, measure(renderArgs), {});
  const value = JSON.parse(rendered.content[0].text);
  if (rendered.isError) return result(value, true, 'convert');
  const out = { ...value, notices: [...notices, ...(value.notices ?? [])] };
  if (images.length && args.to !== 'docx') out.images = images;
  return result(out, false, 'convert');
}
