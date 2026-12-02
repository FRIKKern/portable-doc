// SPDX-License-Identifier: Apache-2.0
// The import_notebook tool: a Jupyter notebook read as portable-doc import -o <name>.json reads it,
// its image outputs sent back as base64 under the names import writes beside the doc.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { readNotebook } from '../cli/notebook-import.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

// The decoded bytes of all images one reply carries: the reply holds them twice (content and
// structuredContent) as base64, so this keeps it well under MAX_REPLY_BYTES with the doc beside it.
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const DEFAULT_NAME = 'notebook';

const MIME = { png: 'image/png', jpg: 'image/jpeg' };

export const importNotebookTool = (annotations) => ({
  name: 'import_notebook',
  annotations,
  description:
    'Turn a Jupyter notebook (.ipynb, nbformat 4 or later) into a PortableDoc, as portable-doc import -o <name>.json does: Markdown cells as blocks, code cells as code in the kernel\'s language, text and error outputs as terminal blocks, each PNG or JPEG output as an image block. ' +
    'Gives { doc, notices, images: [{ name, mime, data }] }: doc and notices what portable-doc import writes and says, and one entry per image output, data its bytes as base64, name the file the image block\'s src names (<name>-cell-4.png), so a client saves each beside the doc. ' +
    `At most ${MAX_IMAGE_BYTES} image bytes are sent in one reply; each image left out is a notebook_image_not_sent notice with its name and path, and its block still names the file. ` +
    'ids: true gives every block an id, as import --ids. Text that is not JSON, or nbformat under 4, is InvalidParams with import\'s message.',
  inputSchema: {
    type: 'object',
    properties: {
      notebook: { type: ['object', 'string'], description: 'The .ipynb JSON, as an object or its text' },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, as portable-doc import --ids' },
      name: { type: 'string', minLength: 1, default: DEFAULT_NAME, description: `the doc's file name without .json, which starts each image's name (default ${DEFAULT_NAME})` },
    },
    required: ['notebook'],
    additionalProperties: false,
  },
});

/** The import_notebook reply for `args`: { doc, notices, images: [{ name, mime, data }] }. */
export function importNotebookReply(args) {
  const { notebook } = args;
  if (typeof notebook !== 'string' && (typeof notebook !== 'object' || notebook === null)) throw bad('notebook must be the .ipynb JSON, as an object or its text');
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  const name = Object.hasOwn(args, 'name') ? args.name : DEFAULT_NAME;
  if (typeof name !== 'string' || name === '' || /[/\\]/.test(name) || name === '.' || name === '..') throw bad('name must be a file name without a folder, such as report');
  const text = typeof notebook === 'string' ? notebook : JSON.stringify(notebook);
  const out = readNotebook(text, { ids: args.ids === true, images: name });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  const images = [];
  let left = MAX_IMAGE_BYTES;
  for (const { name: file, data } of out.images) {
    if (data.length > left) {
      const at = doc.blocks.findIndex((b) => b.type === 'image' && b.src === file);
      notices.push({ code: 'notebook_image_not_sent', path: `/blocks/${at}`, name: file, bytes: data.length, max: MAX_IMAGE_BYTES, fix: 'import with the command line, which writes each image beside the doc' });
      continue;
    }
    left -= data.length;
    images.push({ name: file, mime: MIME[file.slice(file.lastIndexOf('.') + 1)], data: data.toString('base64') });
  }
  return { doc, notices, images };
}
