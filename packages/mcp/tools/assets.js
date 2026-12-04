// SPDX-License-Identifier: Apache-2.0
// The assets MCP tool. tools.js lists this file as the tool assets, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { references } from '../../cli/doc-assets.js';
import { isName } from '../graph.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 460;
export const help = 'list every file a doc references and whether it stays inside the doc\'s folder';
export const flow = 'doc-assets.js ─► the images and links walks, paths only ─► { assets: [{ path, kind, ref, file, inside }] }';
export const readme = '| `assets` | `doc`, and `name` (the doc\'s relative file name, such as `guide/setup.json`; `doc.json` when left out) | `{ assets: [{ path, kind, ref, file, inside }] }`, every file the doc references, nested blocks too, in document order: an image\'s, figure\'s or field-image\'s src (as `images` lists it), an embed\'s `target`, and every other address the `links` walk finds (a link, a card\'s media, a video\'s poster, a chart\'s data file); `path` the block\'s JSON pointer, `kind` its type, `ref` the reference as written, `file` where it points relative to the folder `name` is in (`?query` and `#fragment` dropped, `%`-escapes decoded), `inside` `false` for a `/path`, a scheme such as `file:` or `mailto:`, or a relative path that leaves the doc\'s folder after its `..` steps, `true` for one that stays in it; `http`, `https`, `//host` and `data:` addresses are listed with `file` and `inside` `null`; `#fragment`-only and empty addresses name no file and are left out; so an agent sharing a doc knows which files to send and which references reach outside its folder; nothing is read from disk and no address is fetched; a `doc` that is not a doc, or a `name` that is not a relative `.json` file name, is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'List every file a PortableDoc references, nested blocks too, and whether each stays inside the doc\'s folder, for an agent preparing to send or publish a doc. ' +
    'Gives { assets: [{ path, kind, ref, file, inside }] } in document order: each image, figure and field-image src as the images tool lists it, each embed target, ' +
    'and every other address the links walk finds (a link, a card\'s media, a video\'s poster, a chart\'s data file). ' +
    "path is the block's JSON pointer, kind its block type, ref the reference as written, file where it points relative to the folder name is in " +
    '(?query and #fragment dropped, %-escapes decoded, resolved from the doc\'s folder as images and links resolve it). ' +
    'inside is false for a /path, any scheme such as file: or mailto:, or a relative path that leaves the doc\'s folder after its .. steps; true for one that stays in it. ' +
    'http, https, //host and data: addresses are listed with file and inside null. #fragment-only and empty addresses name no file and are left out. ' +
    'Nothing is read from disk and no address is fetched: the answer is from the paths alone, so a file inside the folder may still be missing.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      name: { type: 'string', minLength: 1, default: 'doc.json', description: "The doc's relative file name, such as guide/setup.json; each file is given relative to the folder this name is in. doc.json when left out" },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  const name = Object.hasOwn(args, 'name') ? args.name : 'doc.json';
  if (!isName(name)) throw bad('name must be a relative .json file name such as guide/setup.json, with no .. and no backslash');
  return result({ assets: references(Array.isArray(args.doc) ? args.doc : args.doc.blocks, name) }, false, 'assets');
}
