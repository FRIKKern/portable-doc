// SPDX-License-Identifier: Apache-2.0
// The import_notebook tool: a Jupyter notebook as the doc portable-doc import writes, its notices,
// and each image output as base64 under the file name import would write it beside the doc.

import path from 'node:path';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { readNotebook } from '../cli/notebook-import.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** At most this many image bytes (decoded) in one reply; the rest are named in notices. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const DEFAULT_NAME = 'notebook';
const MIME = { png: 'image/png', jpg: 'image/jpeg' };

export const importNotebookTool = (annotations) => ({
  name: 'import_notebook',
  annotations,
  description:
    'Turn a Jupyter notebook (.ipynb, nbformat 4 or later) into a PortableDoc, as portable-doc import -o <name>.json does: Markdown cells as their blocks, code cells as code in the kernel\'s language, stream and error outputs as terminal blocks, each PNG or JPEG output an image block. ' +
    'Gives { doc, notices, images: [{ name, mime, data }] }: doc and notices what portable-doc import writes and prints for it, and one entry per image output, name the file import would write beside the doc (<name>-cell-3.png) and the image block\'s src, data its bytes as base64, so save each beside the doc. ' +
    `At most ${MAX_IMAGE_BYTES} image bytes are sent; each image past that is left out of images with a notebook_image_not_sent notice naming it (its block stays). ` +
    'ids: true gives every block an id, as import --ids. Text that is not JSON, or a notebook under nbformat 4, is InvalidParams with the message import gives.',
  inputSchema: {
    type: 'object',
    properties: {
      notebook: { type: ['object', 'string'], description: 'The .ipynb notebook: its JSON as an object, or its text' },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, as portable-doc import --ids' },
      name: { type: 'string', default: DEFAULT_NAME, description: 'The doc\'s file name or its stem (report.json or report): images are named for it, report-cell-3.png' },
    },
    required: ['notebook'],
    additionalProperties: false,
  },
});

/** The import_notebook reply for checked `args`: { doc, notices, images: [{ name, mime, data }] }. */
export function importNotebookReply(args) {
  const { notebook } = args;
  if (typeof notebook !== 'string' && !isMap(notebook)) throw bad('notebook must be the notebook JSON as an object, or its text');
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  const name = Object.hasOwn(args, 'name') ? args.name : DEFAULT_NAME;
  if (typeof name !== 'string' || /[/\\]/.test(name)) throw bad('name must be a file name such as report.json, with no folder');
  // As import takes it from -o: report.json gives report-cell-3.png.
  const stem = path.basename(name, path.extname(name));
  if (stem === '' || stem === '.' || stem === '..') throw bad('name must be a file name such as report.json, with no folder');
  const out = readNotebook(typeof notebook === 'string' ? notebook : JSON.stringify(notebook), { ids: args.ids === true, images: stem });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  const images = [];
  let left = MAX_IMAGE_BYTES;
  for (const { name: file, data } of out.images) {
    if (data.length <= left) {
      left -= data.length;
      images.push({ name: file, mime: MIME[path.extname(file).slice(1)], data: data.toString('base64') });
      continue;
    }
    const at = doc.blocks.findIndex((b) => b.type === 'image' && b.src === file);
    notices.push({ code: 'notebook_image_not_sent', path: `/blocks/${at}`, name: file, bytes: data.length, max: MAX_IMAGE_BYTES, fix: 'import with the command line, which writes each image beside the doc' });
  }
  return { doc, notices, images };
}
