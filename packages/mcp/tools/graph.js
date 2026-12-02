// SPDX-License-Identifier: Apache-2.0
// The graph MCP tool. tools.js lists this file as the tool graph, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { graphReply, graphTool } from '../graph.js';
import { DOC, LOCAL, checkDoc, result } from '../tool-kit.js';

export const order = 240;
export const help = 'map which docs link to which, with backlinks, orphans and missing links';
export const flow = 'graph.js ─► packages/cli/commands/graph.js linkTarget over every doc\'s links ─► { edges, backlinks, orphans, missing }';
export const readme = '| `graph` | `docs` (2 to 50 entries `{ name, doc }`, `name` a relative `.json` path such as `guide/setup.json`), optional `to` (one name), optional `orphans` (default `false`), optional `root` (one name) | `{ edges: [{ from, to, path, kind }], backlinks: { name: [from...] }, orphans: [name...], missing: [{ from, href, path, kind }] }`, the map `portable-doc graph --json` gives for the same docs written as files named `name`: an edge for each relative `.json` address (the `#name` ignored) and each `[[wikilink]]` naming a doc by its title or file name, case ignored, as `links --check` resolves them, a link from a doc to itself no edge; `path` the JSON pointer of the linking block, `kind` `link` or `wikilink`; `backlinks` each doc\'s linking docs in order; `orphans` the docs no other doc links to, `root` (an index or README) never one, as `--root-doc`; `missing` each `.json` link or wikilink that names no doc sent; `to` gives only `{ edges, backlinks }` for that doc, as `--to`, and `orphans: true` only `{ orphans }`, as `--orphans`; a name that is not a relative `.json` path, a name used twice, or a `to` or `root` that names no doc is `InvalidParams` naming it |';

export const schema = graphTool(DOC, LOCAL);

export const handler = (args, size) => result(graphReply(args, (doc, name) => checkDoc(doc, size, name)), false, 'graph');
