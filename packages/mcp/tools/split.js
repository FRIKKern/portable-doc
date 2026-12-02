// SPDX-License-Identifier: Apache-2.0
// The split MCP tool. tools.js lists this file as the tool split, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { splitReply, splitTool } from '../split.js';
import { DOC, LOCAL, checkDoc, result } from '../tool-kit.js';

export const order = 210;
export const help = 'cut a doc into one doc per top-level heading, links pointed at their part';
export const flow = 'split.js ─► packages/cli/commands/split.js partFiles + split-links.js relinkParts on a copy ─► { parts: [{ name, title, doc }], index? }';
export const readme = '| `split` | `doc`, optional `level` (a whole number from 1 to 6, default 2), optional `keep_links` (default `false`), optional `index` (default `false`) | `{ parts: [{ name, title, doc }] }`, the docs `portable-doc split` writes, on a copy: the doc\'s top-level blocks cut at each heading of `level`, one doc per part; `name` the file `split` would write (`01-install.json`, `00-intro.json` for the blocks before the first heading, the names `split --dry-run --json` lists), `title` the part\'s title (the doc\'s title and the heading\'s text) or `null`, and `doc` the part, which keeps the doc\'s other keys and validates when the doc does; a `#link` whose heading or block went to another part becomes `./03-configure.json#configure`, and one whose anchor changes in its own part follows it, as `split` rewrites them; `keep_links: true` leaves every address, as `--keep-links`; `index: true` adds `index`, the doc `split --index` writes as `index.json`; a doc with no top-level heading of that level is `InvalidParams` saying so, and so is a `doc` that is not a doc; a reply too big to send is a tool error naming the part count, never cut |';

export const schema = splitTool(DOC, LOCAL);

export function handler(args, size) {
  checkDoc(args.doc, size);
  const value = splitReply(args);
  const reply = result(value, false, 'split');
  if (!reply.isError) return reply;
  // Refused whole, never cut: the error says how many parts there were.
  return result({ error: `${reply.structuredContent.error}; the split has ${value.parts.length} parts, so cut at another level or send part of the doc` }, true, 'split');
}
