// SPDX-License-Identifier: Apache-2.0
// The relink MCP tool. tools.js lists this file as the tool relink, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { relinkReply, relinkTool } from '../relink.js';
import { DOC, LOCAL, result } from '../tool-kit.js';

export const order = 200;
export const help = 'move one address to another across the doc';
export const flow = 'relink.js ─► packages/cli/commands/relink.js moved on a copy ─► { doc, moved: [{ path, from, to }] }';
export const readme = '| `relink` | `doc`, or `docs` (1 to 200 `{ name, doc }`), and `from`, `to` (addresses), optional `prefix` (default `false`), or `from_host`, `to_host` (bare hosts), optional `include_subdomains` and `https` (default `false`) | `{ doc, moved: [{ path, from, to }] }`, as `portable-doc relink --write` rewrites a file and `--json` lists it, on a copy: each address equal to `from`, or `from#fragment` (the fragment kept), in the places `links` reads (link marks, link nodes, and the `href`, `src`, `poster` and `url` of blocks, nested ones too) becomes `to`, ids and words untouched; `moved` lists each place, `path` the block\'s JSON pointer, the rows `relink --json` prints without their `file`; `prefix: true` moves every address under `from` to under `to`, as `--prefix` does, each prefix ending with `/` or a whole scheme and host; `from_host` and `to_host` instead of `from` and `to` move every `http` and `https` address on that host (case folded) to the new host, scheme, `user@`, port, path, query and `#fragment` kept, as `relink --domain` does, nothing fetched; `include_subdomains: true` moves hosts under it too, each keeping its own part, and `https: true` makes each moved address `https`, as `--include-subdomains` and `--https` do; `docs` gives `{ docs: [{ name, doc }], moved: [{ name, path, from, to }] }`, the docs sorted by name, the rows `relink --json` prints for files of those names with `name` for `file`; nothing to move gives `moved: []`; a `to` a reader would not follow (`javascript:`, `//host`, empty) is `InvalidParams`, and so are `from` or `prefix` beside `from_host`, a host that is not bare, `doc` and `docs` together, and a `doc` that is not a doc |';

export const schema = relinkTool(DOC, LOCAL);

export const handler = (args, size) => result(relinkReply(args, size), false, 'relink');
