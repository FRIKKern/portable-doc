// SPDX-License-Identifier: Apache-2.0
// The import_notebook MCP tool. tools.js lists this file as the tool import_notebook, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { readNotebook } from '../../cli/notebook-import.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { LOCAL, bad, isMap, result } from '../tool-kit.js';

// The base64 text of all images one reply sends; an image past it is named in a notice instead,
// so the doc, its notices and the images stay under the reply cap.
export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

export const order = 255;
export const help = 'turn a Jupyter notebook into a doc, with notices and its image outputs';
export const flow = '../cli/notebook-import.js readNotebook ─► { doc: { title?, blocks }, notices, images: [{ name, mime, data }] }';
export const readme = '| `import_notebook` | `notebook` (a `.ipynb` as an object or its JSON text, at most 16 MiB), optional `name` (the image file name start, default `notebook`), optional `ids` and `all_cells` (booleans) | `{ doc: { title?, blocks }, notices, images: [{ name, mime, data }] }`: the doc and notices `portable-doc import name.ipynb -o name.json` writes (`--ids` with `ids: true`, `--all-cells` with `all_cells: true`), and each image output as base64 `data` under the file name the import writes it to (`name-cell-4.png`), so a client saves it beside the doc; images past 6 MiB of base64 in all are left out, each named in a `notebook_image_not_sent` notice; a notebook that is not JSON or not nbformat 4 or later is `InvalidParams` with the import\'s message |';

export const schema = {
  annotations: LOCAL,
  description:
    'Turn a Jupyter notebook (.ipynb, nbformat 4 or later) into a PortableDoc, as portable-doc import name.ipynb -o name.json does: Markdown cells as blocks, code cells as code in the kernel language, stream and error outputs as terminal blocks, image outputs as image blocks, cell tags honoured. ' +
    'Gives { doc, notices, images }: the doc and notices the import writes, and each image output as { name, mime, data } with data base64, name the file the doc\'s image block points at (name-cell-4.png); save each beside the doc. ' +
    'Images past 6 MiB of base64 in all are not sent, each named in a notebook_image_not_sent notice. ids: true gives every block an id as import --ids; all_cells: true reads every cell as untagged, as import --all-cells.',
  inputSchema: {
    type: 'object',
    properties: {
      notebook: { type: ['object', 'string'], description: 'The .ipynb: its JSON as an object, or its text, at most 16 MiB' },
      name: { type: 'string', default: 'notebook', description: 'The start of each image file name, as the doc file name without .json: report gives report-cell-4.png' },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, nested ones too, as portable-doc import --ids' },
      all_cells: { type: 'boolean', default: false, description: 'true reads every cell as untagged (remove-cell, hide-input, …), as portable-doc import --all-cells' },
    },
    required: ['notebook'],
    additionalProperties: false,
  },
};

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' };

/** An image's type by its first bytes, else by its file name's extension. */
function mimeOf(name, data) {
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'image/png';
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46) return 'image/gif';
  return MIME[name.split('.').pop().toLowerCase()] ?? 'application/octet-stream';
}

function flag(args, key) {
  if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  return args[key] === true;
}

function nameOf(args) {
  if (!Object.hasOwn(args, 'name')) return 'notebook';
  const v = args.name;
  if (typeof v !== 'string' || !v || v === '.' || v === '..' || /[/\\\0]/.test(v)) throw bad('name must be a file name start such as report, with no / or \\');
  return v;
}

export function handler(args) {
  const nb = args.notebook;
  if (typeof nb !== 'string' && !isMap(nb)) throw bad('notebook must be the .ipynb JSON as an object, or its text');
  const text = typeof nb === 'string' ? nb : JSON.stringify(nb);
  if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES) throw bad(`notebook is over ${MAX_MESSAGE_BYTES} bytes`);
  const ids = flag(args, 'ids');
  const allCells = flag(args, 'all_cells');
  const out = readNotebook(text, { ids, images: nameOf(args), allCells });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  const images = [];
  let sent = 0;
  for (const { name, data } of out.images) {
    const base64 = data.toString('base64');
    if (sent + base64.length > MAX_IMAGE_BYTES) {
      notices.push({ code: 'notebook_image_not_sent', path: '/blocks', name, bytes: data.length, max: MAX_IMAGE_BYTES, fix: 'import with the command line, which writes each image beside the doc' });
      continue;
    }
    sent += base64.length;
    images.push({ name, mime: mimeOf(name, data), data: base64 });
  }
  return result({ doc, notices, images }, false, 'import_notebook');
}
