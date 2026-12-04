// SPDX-License-Identifier: Apache-2.0
// The assets MCP tool: every file a doc references and whether it stays inside the doc's folder, for an agent
// about to send or publish a doc. tools.js lists this file as the tool assets, at its order. See tools.js.

import { assetRefs, isInside } from '../../cli/asset-refs.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 185;
export const help = "list every file a doc references, and whether it stays inside the doc's folder";
export const flow = "asset-refs.js ─► images' and links' walk, paths resolved, nothing read ─► { assets: [{ path, kind, ref, inside }] }";
export const readme = "| `assets` | `doc`, optional `name` (the doc's relative path, default `doc.json`) | `{ assets: [{ path, kind, ref, inside }] }`, every file the doc references in document order (an image's or figure's `src`, a field-image's value, a link or other address, an embed's `target`, a chart's `data`), nested blocks too: `path` the block's JSON pointer, `kind` its block type, `ref` the address as written, `inside` `true` when it resolves inside the doc's folder as `images` and `links` resolve it, `false` when it is a `/path`, `//host`, has a scheme other than http, https or data:, or leaves the folder once its `..` segments are resolved, and `null` for a web or `data:` address; a bare `#name` is left out; nothing is read from disk and no address is fetched; a `name` that is not a relative path inside the folder is `InvalidParams` |";

export const schema = {
  annotations: LOCAL,
  description:
    'List every file a PortableDoc references, nested blocks too, with whether it stays inside the doc\'s folder, so an agent sending or publishing a doc knows which files go with it and which point elsewhere. ' +
    'Gives { assets: [{ path, kind, ref, inside }] } in document order: an image\'s or figure\'s src, a field-image\'s value, each link and other address, an embed\'s target and a chart\'s data. ' +
    "path is the block's JSON pointer, kind its block type, ref the address as written. inside is true when the address resolves inside the doc's folder (name, default doc.json, places the doc), " +
    'false when it is a /path or //host, has a scheme other than http, https or data:, or leaves the folder once its .. segments are resolved, and null for a web or data: address. ' +
    'A bare #name is left out. Nothing is read from disk and no address is fetched.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      name: { type: 'string', minLength: 1, description: "The doc's path relative to its project, such as guide/setup.json; its folder is the one references must stay inside. Default doc.json" },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  const name = Object.hasOwn(args, 'name') ? args.name : 'doc.json';
  if (typeof name !== 'string' || name === '' || /^[/\\]|^[a-z]:/i.test(name) || name.includes('\\') || name.split('/').includes('..')) {
    throw bad("name must be the doc's relative path with / between folders and no .. segment, such as guide/setup.json");
  }
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  return result({ assets: assetRefs(blocks).map((row) => ({ ...row, inside: isInside(name, row.ref) })) }, false, 'assets');
}
