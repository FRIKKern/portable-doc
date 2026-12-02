// SPDX-License-Identifier: Apache-2.0
// The import_notebook MCP tool. tools.js lists this file as the tool import_notebook, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.
// The read is portable-doc import's own (packages/cli/notebook-read.js, ids as import --ids adds them), so the doc and
// notices are what the command line writes; each image output comes back base64 under the name it would write.

import { withIds } from '../../cli/import-ids.js';
import { readNotebook } from '../../cli/notebook-read.js';
import { LOCAL, bad, isMap, result } from '../tool-kit.js';

/** At most this many decoded image bytes in one reply; images past it are named in notices, not sent. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MIME = { png: 'image/png', jpg: 'image/jpeg' };
const decodedBytes = (b64) => Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);

export const order = 250;
export const help = 'turn a Jupyter notebook into a doc, with notices and its image outputs';
export const flow = 'packages/cli/notebook-read.js readNotebook ─► { doc, notices, images: [{ name, mime, data }] }';
export const readme = `| \`import_notebook\` | \`notebook\` (the .ipynb JSON, an object or its text), \`name?\` (the doc's file name, default \`notebook.json\`), \`ids?\` | \`{ doc, notices, images: [{ name, mime, data }] }\`, the same import as \`portable-doc import <notebook> -o <name>\`: Markdown cells as blocks, code cells as code, text and error outputs as terminal blocks, each PNG or JPEG output an image block whose \`src\` is the file \`portable-doc import\` writes (\`report-cell-3.png\` for \`report.json\`), sent in \`images\` as base64 \`data\` for the client to save beside the doc; images past ${MAX_IMAGE_BYTES} bytes in all are not sent, each named in a \`notebook_image_not_sent\` notice; \`ids: true\` adds an id to every block as \`import --ids\` does; text that is not JSON or a notebook under nbformat 4 is \`InvalidParams\` with the command line's message |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Turn a Jupyter notebook (.ipynb, nbformat 4) into a PortableDoc, as portable-doc import <notebook> -o <name> does: Markdown cells as blocks, code cells as code in the kernel language, ' +
    'text and error outputs as terminal blocks, HTML outputs left out with a notice. Gives { doc, notices, images: [{ name, mime, data }] }: each PNG or JPEG output is an image block whose src is ' +
    `the file name portable-doc import writes (report-cell-3.png for name report.json), and its bytes come back base64 in images under that name, to save beside the doc. Images past ${MAX_IMAGE_BYTES} bytes in all ` +
    'are not sent, each named in a notebook_image_not_sent notice. ids: true adds an id to every block, as import --ids does. Then validate, apply_ops and render the doc.',
  inputSchema: {
    type: 'object',
    properties: {
      notebook: { type: ['object', 'string'], description: 'The .ipynb JSON: the notebook object, or its text' },
      name: { type: 'string', description: "The doc's file name, such as report.json; image file names start with it (report-cell-3.png). Default notebook.json" },
      ids: { type: 'boolean', description: 'Add an id to every block, as portable-doc import --ids does. Default false' },
    },
    required: ['notebook'],
    additionalProperties: false,
  },
};

export function handler(args) {
  const { notebook, name = 'notebook.json', ids = false } = args;
  if (typeof notebook !== 'string' && !isMap(notebook)) throw bad('notebook must be the .ipynb JSON: an object, or its text');
  if (typeof name !== 'string' || !name || /[/\\]/.test(name)) throw bad('name must be a file name without a folder, such as report.json');
  if (typeof ids !== 'boolean') throw bad('ids must be true or false');
  // The stem as import takes it from -o: path.basename(output, path.extname(output)).
  const stem = name.replace(/(.)\.[^.]*$/, '$1');
  const out = readNotebook(typeof notebook === 'string' ? notebook : JSON.stringify(notebook), { images: stem });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = ids ? withIds(out.doc, out.notices) : out;
  const images = [];
  let sent = 0;
  for (const { name: file, base64 } of out.images) {
    const bytes = decodedBytes(base64);
    if (sent + bytes <= MAX_IMAGE_BYTES) {
      sent += bytes;
      images.push({ name: file, mime: MIME[file.slice(file.lastIndexOf('.') + 1)], data: base64 });
    } else {
      const at = doc.blocks.findIndex((b) => b.type === 'image' && b.src === file);
      notices.push({ code: 'notebook_image_not_sent', path: `/blocks/${at}`, name: file, bytes, max: MAX_IMAGE_BYTES, fix: 'import the notebook with portable-doc import -o, which writes each image beside the doc' });
    }
  }
  return result({ doc, notices, images }, false, 'import_notebook');
}
