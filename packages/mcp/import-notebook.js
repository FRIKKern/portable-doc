// SPDX-License-Identifier: Apache-2.0
// The import_notebook tool: a Jupyter notebook (.ipynb) as a doc, as portable-doc import -o writes it,
// with each image output as base64 under the name the CLI writes it beside the doc.

import path from 'node:path';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { readNotebook } from '../cli/notebook-import.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const NAME = 'doc.json';
const MIME = { png: 'image/png', jpg: 'image/jpeg' };
/** How many image bytes (decoded) one reply sends; the rest are named in notices. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export const importNotebookTool = (annotations) => ({
  name: 'import_notebook',
  annotations,
  description:
    'Turn a Jupyter notebook (.ipynb, nbformat 4 or later) into a PortableDoc, as portable-doc import -o does: Markdown cells as blocks, code cells as code in the kernel\'s language, stream and error outputs as terminal blocks, each PNG or JPEG output as an image block. ' +
    'Gives { doc, notices, images: [{ name, mime, data }] }: doc and notices exactly what portable-doc import writes for the notebook saved as name (default doc.json); images each image output, data its bytes as base64, name the file the doc\'s image block points at (doc-cell-3.png), so save each next to the doc. ' +
    `At most ${MAX_IMAGE_BYTES} image bytes are sent; each image past that is left out of images with a notebook_image_not_sent notice naming it. With ids: true every block gets an id, as portable-doc import --ids gives them. ` +
    'Text that is not JSON, or a notebook under nbformat 4, is InvalidParams with the message portable-doc import gives.',
  inputSchema: {
    type: 'object',
    properties: {
      notebook: { type: ['object', 'string'], description: 'The .ipynb file: its JSON as an object, or its text' },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, as portable-doc import --ids does' },
      name: { type: 'string', default: NAME, description: "The doc's file name; image files are named from it (report.json gives report-cell-3.png)" },
    },
    required: ['notebook'],
    additionalProperties: false,
  },
});

/** The import_notebook reply for checked `args`: { doc, notices, images }. */
export function importNotebookReply(args) {
  const { notebook } = args;
  if (typeof notebook !== 'string' && (typeof notebook !== 'object' || notebook === null)) throw bad('notebook must be the .ipynb JSON, as an object or its text');
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  const name = Object.hasOwn(args, 'name') ? args.name : NAME;
  if (typeof name !== 'string') throw bad('name must be a file name such as report.json');
  const file = path.basename(name.replace(/\\/g, '/'));
  const stem = path.basename(file, path.extname(file));
  if (!stem) throw bad('name must be a file name such as report.json');
  const text = typeof notebook === 'string' ? notebook : JSON.stringify(notebook);
  const out = readNotebook(text, { ids: args.ids === true, images: stem });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  const images = [];
  let sent = 0;
  for (const { name: image, data } of out.images) {
    if (sent + data.length > MAX_IMAGE_BYTES) {
      const at = doc.blocks.findIndex((b) => b.type === 'image' && b.src === image);
      notices.push({ code: 'notebook_image_not_sent', path: `/blocks/${at}`, name: image, bytes: data.length, max: MAX_IMAGE_BYTES, fix: 'import the notebook with portable-doc import -o, which writes each image beside the doc' });
      continue;
    }
    sent += data.length;
    images.push({ name: image, mime: MIME[path.extname(image).slice(1)], data: data.toString('base64') });
  }
  return { doc, notices, images };
}
