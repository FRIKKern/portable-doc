// SPDX-License-Identifier: Apache-2.0
// The images MCP tool. tools.js lists this file as the tool images, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { MAX_ALT, imageRows } from '../images.js';
import { DOC, LOCAL, checkDoc, result } from '../tool-kit.js';

export const order = 180;
export const help = 'list every image with its alt, size and what a reader would miss';
export const flow = 'images.js ─► packages/cli/commands/images.js images + lint\'s alt rules ─► { images: [{ path, type, src, alt, width, height, problems }] }';
export const readme = '| `images` | `doc` | `{ images: [{ path, type, src, alt, width, height, problems }] }`, the rows `portable-doc images --json` prints for one doc without their `file`, each with what a reader would miss: every `image`, `figure` with a `src` and `field-image`, nested blocks too (a figure\'s image, a section, a callout\'s body), in document order; `path` the block\'s JSON pointer (`/blocks/3/child` for a figure\'s image), `alt` its alt text (a figure\'s `alt` or `caption`, a field-image\'s `label`), `width` and `height` as the block sets them, else `null`; `problems` lists `no-alt`, `alt-filename` (alt text that is a file name, such as `IMG_1.jpg`, as `lint` judges it), `alt-long` (more than 150 characters), `no-size` (an `image` with no `width` or no `height`, so the page jumps as it loads) and `unsafe-src` (a `src` that is not `http`, `https`, a relative path or `data:image`, such as `javascript:` or `//host`), `[]` when there is nothing to fix, so an agent fixes each with one `apply_ops` edit to the block at its `path`; a doc without images gives `{ images: [] }`, and a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'List every image a PortableDoc holds, nested blocks too, as portable-doc images --json does: each image, figure with a src and field-image. ' +
    "Gives { images: [{ path, type, src, alt, width, height, problems }] } in document order: path the block's JSON pointer, such as /blocks/3/child for a figure's image, " +
    "alt its alt text (a figure's alt or caption, a field-image's label), width and height as the block sets them, else null. " +
    `problems names what a reader would miss: no-alt, alt-filename (alt that is a file name such as IMG_1.jpg), alt-long (alt over ${MAX_ALT} characters), ` +
    'no-size (an image with no width or no height, so the page jumps as it loads) and unsafe-src (a src that is not http, https, a relative path or data:image). ' +
    'A doc without images gives { images: [] }. Fix each problem with one apply_ops edit to the block at its path.',
  inputSchema: { type: 'object', properties: { doc: DOC }, required: ['doc'], additionalProperties: false },
};

export const handler = (args, size) => (checkDoc(args.doc, size), result({ images: imageRows(Array.isArray(args.doc) ? args.doc : args.doc.blocks) }, false, 'images'));
