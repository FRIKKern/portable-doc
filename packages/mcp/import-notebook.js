// SPDX-License-Identifier: Apache-2.0
// The import_notebook tool: a Jupyter notebook read as portable-doc import reads it, its image outputs
// sent back as base64 under the names the command line writes them, for the client to save beside the doc.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { readNotebook } from '../cli/notebook-import.js';
import { clip } from './section.js';

// The image bytes one reply sends, decoded: base64 adds a third, and the reply must stay under MAX_REPLY_BYTES.
export const MAX_NOTEBOOK_IMAGE_BYTES = 4 * 1024 * 1024;
export const DEFAULT_NAME = 'notebook';

const MIME = { png: 'image/png', jpg: 'image/jpeg' };
const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

export const importNotebookTool = (annotations) => ({
  name: 'import_notebook',
  annotations,
  description:
    'Turn a Jupyter notebook (.ipynb, nbformat 4 or later) into a PortableDoc, as portable-doc import -o <name>.json does: Markdown cells as blocks, code cells as code in the kernel\'s language, stream and error outputs as terminal blocks, each PNG or JPEG output an image block. ' +
    'Gives { doc, notices, images: [{ name, mime, data }] }: doc and notices what portable-doc import writes and prints for it, images each image output as base64 data under the file name the image block\'s src names (name-cell-3.png), to save beside the doc. ' +
    `At most ${MAX_NOTEBOOK_IMAGE_BYTES} image bytes are sent; each image past that is named in a notebook_image_not_sent notice instead. With ids: true every block gets an id, as portable-doc import --ids. Text that is not JSON, or nbformat under 4, is InvalidParams.`,
  inputSchema: {
    type: 'object',
    properties: {
      notebook: { type: ['object', 'string'], description: 'The .ipynb file: its JSON as an object, or its text' },
      name: { type: 'string', minLength: 1, default: DEFAULT_NAME, description: 'The doc\'s file name without .json, such as report: its images are named report-cell-3.png' },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, as portable-doc import --ids' },
    },
    required: ['notebook'],
    additionalProperties: false,
  },
});

/** The import_notebook reply for `args`: { doc, notices, images: [{ name, mime, data }] }; bad arguments throw InvalidParams. */
export function importNotebookReply(args) {
  const { notebook, ids = false, name = DEFAULT_NAME } = args;
  if (typeof notebook !== 'string' && (typeof notebook !== 'object' || notebook === null)) throw bad('notebook must be the .ipynb JSON as an object, or its text');
  if (typeof ids !== 'boolean') throw bad('ids must be true or false');
  if (typeof name !== 'string' || name === '' || /[/\\]/.test(name)) throw bad(`name must be a file name without folders, such as report, got ${JSON.stringify(clip(String(name)))}`);
  const out = readNotebook(typeof notebook === 'string' ? notebook : JSON.stringify(notebook), { ids, images: name });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  const images = [];
  let sent = 0;
  for (const { name: file, data } of out.images) {
    if (sent + data.length <= MAX_NOTEBOOK_IMAGE_BYTES) {
      sent += data.length;
      images.push({ name: file, mime: MIME[file.slice(file.lastIndexOf('.') + 1)], data: data.toString('base64') });
      continue;
    }
    const at = doc.blocks.findIndex((b) => b.type === 'image' && b.src === file);
    notices.push({ code: 'notebook_image_not_sent', path: `/blocks/${at}`, name: file, bytes: data.length, max: MAX_NOTEBOOK_IMAGE_BYTES, fix: 'import with portable-doc import -o, which writes each image beside the doc' });
  }
  return { doc, notices, images };
}
