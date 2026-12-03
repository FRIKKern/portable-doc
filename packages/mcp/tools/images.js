// SPDX-License-Identifier: Apache-2.0
// The images MCP tool. tools.js lists this file as the tool images, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { MAX_ALT, imageRows } from '../images.js';
import { MAX_IMAGES_DOCS, imagesSets } from '../images-sets.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 180;
export const help = 'list every image with its alt, size and what a reader would miss';
export const flow = 'images.js ─► packages/cli/commands/images.js images + lint\'s alt rules ─► { images: [{ path, type, src, alt, width, height, problems }] }';
export const readme = '| `images` | `doc`, or `docs` (1 to 200 `{ name, doc }`, names relative file names such as `guide/setup.json`) | `{ images: [{ path, type, src, alt, width, height, problems }] }`, the rows `portable-doc images --json` prints for one doc without their `file`, each with what a reader would miss: every `image`, `figure` with a `src` and `field-image`, nested blocks too (a figure\'s image, a section, a callout\'s body), in document order; `path` the block\'s JSON pointer (`/blocks/3/child` for a figure\'s image), `alt` its alt text (a figure\'s `alt` or `caption`, a field-image\'s `label`), `width` and `height` as the block sets them, else `null`; `problems` lists `no-alt`, `alt-filename` (alt text that is a file name, such as `IMG_1.jpg`, as `lint` judges it), `alt-long` (more than 150 characters), `no-size` (an `image` with no `width` or no `height`, so the page jumps as it loads) and `unsafe-src` (a `src` that is not `http`, `https`, a relative path or `data:image`, such as `javascript:` or `//host`), `[]` when there is nothing to fix, so an agent fixes each with one `apply_ops` edit to the block at its `path`; a doc without images gives `{ images: [] }`; `docs` gives `{ images, shared }`, `images` the rows across the set, each with its doc\'s `name`, the docs sorted by name, the rows `images <folder> --json` prints for a folder holding those docs under those names with `name` for `file`, and `shared: [{ src, names, alts }]` each `src` more than one doc uses, with those docs\' names and every distinct alt they give it, so an agent fixing alt text across a set of notes sees each image once; nothing is read from disk and no address is fetched; `doc` and `docs` together, or a `doc` that is not a doc, is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'List every image a PortableDoc holds, nested blocks too, as portable-doc images --json does: each image, figure with a src and field-image. ' +
    "Gives { images: [{ path, type, src, alt, width, height, problems }] } in document order: path the block's JSON pointer, such as /blocks/3/child for a figure's image, " +
    "alt its alt text (a figure's alt or caption, a field-image's label), width and height as the block sets them, else null. " +
    `problems names what a reader would miss: no-alt, alt-filename (alt that is a file name such as IMG_1.jpg), alt-long (alt over ${MAX_ALT} characters), ` +
    'no-size (an image with no width or no height, so the page jumps as it loads) and unsafe-src (a src that is not http, https, a relative path or data:image). ' +
    'A doc without images gives { images: [] }. Fix each problem with one apply_ops edit to the block at its path. ' +
    `Send docs, 1 to ${MAX_IMAGES_DOCS} { name, doc } entries named by relative file names such as guide/setup.json, instead of doc to see the images of a set of notes in one call: ` +
    'it gives { images, shared }, images the rows across the set, each also with name, its doc\'s name, the docs sorted by name, as portable-doc images <folder> --json lists a folder holding those docs under those names (name for file), ' +
    'and shared: [{ src, names, alts }], each src more than one doc uses, with those docs\' names and every distinct alt they give it, so one image is fixed alike everywhere. ' +
    'Nothing is read from disk and no address is fetched. doc and docs together is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_IMAGES_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: "The doc's relative file name, such as guide/setup.json; each of its rows carries it as name" }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'Instead of doc: the docs to list the images of together, as images <folder> does',
      },
    },
    required: [],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const [one, many] = [Object.hasOwn(args, 'doc'), Object.hasOwn(args, 'docs')];
  if (one && many) throw bad('doc and docs cannot be used together: send one doc, or the docs as { name, doc } entries');
  if (!one && !many) throw bad('images needs doc, or docs');
  if (many) return result(imagesSets(args.docs, size), false, 'images');
  checkDoc(args.doc, size);
  return result({ images: imageRows(Array.isArray(args.doc) ? args.doc : args.doc.blocks) }, false, 'images');
}
