// SPDX-License-Identifier: Apache-2.0
// The convert MCP tool: text in any format the import tool reads, rendered in any format the render
// tool writes, in one call, as `portable-doc convert` does with two files. It runs the import and render
// tools' own handlers, so it is no third path, and never reaches Barkpark: html renders locally.
// tools.js lists this file as the tool convert; see tools.js. Nothing is fetched.

import { formatNames } from '../../cli/formats.js';
import { measure } from '../limits.js';
import { LOCAL, bad, result } from '../tool-kit.js';
import { FORMATS as FROM, handler as importDoc, schema as importSchema } from './import.js';
import { handler as renderDoc, schema as renderSchema } from './render.js';

const FROM_NAMES = Object.keys(FROM);
const TO_NAMES = formatNames({ mcp: true });
// The render options, as the render tool takes them: every argument but doc and format.
const { doc: _doc, format: _format, ...OPTIONS } = renderSchema.inputSchema.properties;

export const order = 258;
export const help = 'turn text in any format import reads into any format render writes, in one call; fetches nothing';
export const flow = 'the import tool\'s handler ─► doc ─► the render tool\'s handler, locally ─► its reply, with notices and images';
export const readme =
  `| \`convert\` | \`text\` (as \`import\` takes it), \`from\` (one of ${FROM_NAMES.join(', ')}), \`to\` (one of ${TO_NAMES.join(', ')}), and the options \`render\` takes for that format (\`section\`, \`width\`, \`links\`, \`omit_types\`, \`name\`, \`man_section\`, …) | ` +
  "what `render` gives for that format (binary formats as base64 with `bytes`), plus `notices`, the import's notices then render's, and `images`, each image the import writes beside the doc as `import` gives them, when there are any: what `portable-doc convert` writes for the same file; html is rendered locally and nothing is fetched; another `from` or `to` is `InvalidParams` naming the formats |";

export const schema = {
  annotations: LOCAL,
  description:
    `Turn text in any format portable-doc import reads (${FROM_NAMES.join(', ')}) into any format portable-doc render writes (${TO_NAMES.join(', ')}) in one call, as portable-doc convert does: ` +
    'the import tool reads the text, then the render tool renders the doc. Gives what render gives for that format (a binary format such as docx as base64 with bytes), plus notices, the import notices then the render ones, and images, the files the import writes beside the doc as import gives them, when there are any. ' +
    'Takes the options render takes for the to format, each as render says. html renders locally; this tool never fetches anything. For a notebook, text may be its JSON as an object.',
  inputSchema: {
    type: 'object',
    properties: {
      text: importSchema.inputSchema.properties.text,
      from: { type: 'string', enum: FROM_NAMES, description: `What the text is, as import's format: ${FROM_NAMES.join(', ')}` },
      to: { type: 'string', enum: TO_NAMES, description: `What to render it as, as render's format: ${TO_NAMES.join(', ')}` },
      ...OPTIONS,
    },
    required: ['text', 'from', 'to'],
    additionalProperties: false,
  },
};

const shown = (v) => JSON.stringify(String(v).slice(0, 40));
const valueOf = (reply) => reply.structuredContent ?? JSON.parse(reply.content[0].text);

export async function handler(args) {
  if (!FROM_NAMES.includes(args.from)) throw bad(`from must be one of ${FROM_NAMES.join(', ')}; got ${shown(args.from)}`);
  if (!TO_NAMES.includes(args.to)) throw bad(`to must be one of ${TO_NAMES.join(', ')}; got ${shown(args.to)}`);
  const imported = importDoc({ text: args.text, format: args.from });
  if (imported.isError) return imported;
  const { doc, notices, images } = valueOf(imported);
  const options = Object.fromEntries(Object.keys(OPTIONS).filter((k) => Object.hasOwn(args, k)).map((k) => [k, args[k]]));
  const renderArgs = { doc, format: args.to, ...options };
  // No base: render never asks the reader, so html is the local render and nothing is fetched.
  const rendered = await renderDoc(renderArgs, measure(renderArgs), {});
  if (rendered.isError) return rendered;
  const value = valueOf(rendered);
  const out = { ...value, notices: [...notices, ...(Array.isArray(value.notices) ? value.notices : [])], ...(images.length ? { images } : {}) };
  return result(out, false, 'convert');
}
