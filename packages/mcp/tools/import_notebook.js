// SPDX-License-Identifier: Apache-2.0
// The import_notebook MCP tool. tools.js lists this file as the tool import_notebook, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { dataImages } from '../../cli/data-images.js';
import { readNotebook } from '../../cli/notebook-import.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { LOCAL, bad, isMap, result } from '../tool-kit.js';

export const order = 330;
export const help = 'turn a Jupyter notebook into a doc, with notices and its images as base64';
export const flow = 'packages/cli/notebook-import.js readNotebook ─► { doc, notices, images: [{ name, mime, data }] }';
export const readme =
  '| `import_notebook` | `notebook` (an nbformat 4 `.ipynb` as an object or its JSON text), optional `name` (the doc\'s file name without `.json`, default `notebook`), `ids` and `all_cells` (booleans) | `{ doc, notices, images: [{ name, mime, data }] }`: `doc` and `notices` what `portable-doc import name.ipynb --ids? --all-cells? -o name.json` writes, each image output and attached image in `images` as base64 `data` under the file name that doc gives it (`name-cell-3.png`), for the client to save beside the doc; images past 6 MiB of base64 in all are not sent, one `notebook_image_not_sent` notice `{ code, path, name, bytes, max, fix }` each; a notebook that is not JSON or under nbformat 4 is `InvalidParams` with the command\'s message |';

// The base64 one reply carries in all, under MAX_REPLY_BYTES with room for the doc; the rest is named in notices.
export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const mimeOf = (name) => MIME[/\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase()] ?? 'application/octet-stream';

export const schema = {
  annotations: LOCAL,
  description:
    'Turn a Jupyter notebook (.ipynb, nbformat 4) into a PortableDoc, as portable-doc import report.ipynb -o report.json does: Markdown cells as blocks, code cells as code in the kernel\'s language, stream and error outputs as terminal blocks, image outputs as image blocks. ' +
    'Gives { doc, notices, images: [{ name, mime, data }] }: the doc and notices the command writes, and each image the doc names as a file, base64 in data, under that file name, for you to save beside the doc. ' +
    'name is the doc\'s file name without .json (default notebook), so report gives report-cell-3.png. Images past 6 MiB of base64 in all are not sent; each is named in a notebook_image_not_sent notice. ' +
    'ids: true gives every block an id as --ids does; all_cells: true ignores remove-* and hide-* cell tags as --all-cells does. Then validate, apply_ops and render the doc.',
  inputSchema: {
    type: 'object',
    properties: {
      notebook: { type: ['object', 'string'], description: 'The notebook: its JSON as an object, or the .ipynb text' },
      name: { type: 'string', default: 'notebook', description: "The doc's file name without .json; image files are named after it (report gives report-cell-3.png)" },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, nested ones too, as portable-doc import --ids' },
      all_cells: { type: 'boolean', default: false, description: 'true reads every cell as written, its remove-* and hide-* tags ignored, as --all-cells' },
    },
    required: ['notebook'],
    additionalProperties: false,
  },
};

function nameOf(args) {
  if (!Object.hasOwn(args, 'name')) return 'notebook';
  const v = args.name;
  if (typeof v !== 'string' || !v || v.length > 200 || /[/\\]/.test(v) || v === '.' || v === '..') throw bad('name must be a file name without folders, such as report');
  return v;
}

export function handler(args) {
  const { notebook } = args;
  if (typeof notebook !== 'string' && !isMap(notebook)) throw bad('notebook must be an object or the .ipynb text');
  for (const key of ['ids', 'all_cells']) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  const text = typeof notebook === 'string' ? notebook : JSON.stringify(notebook);
  if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES) throw bad(`notebook is over ${MAX_MESSAGE_BYTES} bytes`);
  const stem = nameOf(args);
  const out = readNotebook(text, { ids: args.ids === true, images: stem, allCells: args.all_cells === true });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  // As the command with -o: a data: image left in the doc is moved to <name>-images/<hash>.<ext>.
  const files = [...out.images, ...dataImages(doc, notices, { stem })];
  const images = [];
  let sent = 0;
  for (const { name, data } of files) {
    const base64 = data.toString('base64');
    if (sent + base64.length > MAX_IMAGE_BYTES) {
      notices.push({ code: 'notebook_image_not_sent', path: '/blocks', name, bytes: base64.length, max: MAX_IMAGE_BYTES, fix: 'import with the command line, which writes each image beside the doc' });
      continue;
    }
    sent += base64.length;
    images.push({ name, mime: mimeOf(name), data: base64 });
  }
  return result({ doc, notices, images }, false, 'import_notebook');
}
