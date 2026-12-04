// SPDX-License-Identifier: Apache-2.0
// The split MCP tool. tools.js lists this file as the tool split, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { splitReply, splitTool } from '../split.js';
import { budgetOf, sizedReply, withSize } from '../split-size.js';
import { DOC, LOCAL, checkDoc, result, toolError } from '../tool-kit.js';

export const order = 210;
export const help = 'cut a doc into one doc per top-level heading, links pointed at their part';
export const flow = 'split.js ─► packages/cli/commands/split.js partFiles + split-links.js relinkParts on a copy; max_words/max_minutes: split-size.js ─► packages/cli/split-size.js sizedParts ─► { parts: [{ name, title, doc }], warnings?, index? }';
export const readme = '| `split` | `doc`, optional `level` (a whole number from 1 to 6, default 2), optional `keep_links` (default `false`), optional `index` (default `false`), optional `max_words` (a whole number from 50) or `max_minutes` (a whole number from 1, 230 words a minute) | `{ parts: [{ name, title, doc }] }`, the docs `portable-doc split` writes, on a copy: the doc\'s top-level blocks cut at each heading of `level`, one doc per part; `name` the file `split` would write (`01-install.json`, `00-intro.json` for the blocks before the first heading, the names `split --dry-run --json` lists), `title` the part\'s title (the doc\'s title and the heading\'s text) or `null`, and `doc` the part, which keeps the doc\'s other keys and validates when the doc does; a `#link` whose heading or block went to another part becomes `./03-configure.json#configure`, and one whose anchor changes in its own part follows it, as `split` rewrites them; `keep_links: true` leaves every address, as `--keep-links`; `index: true` adds `index`, the doc `split --index` writes as `index.json`; `max_words` or `max_minutes` groups consecutive sections into parts as large as fit in the budget, as `split --max-words` and `--max-minutes` cut them, a section over it cut at its subheadings, the smaller budget holding when both are given, and adds `warnings`, one line per section kept whole over the budget as it has no subheading to cut at (`[]` when every part fits); a `max_words` under 50 is `InvalidParams`; a doc with no top-level heading of that level is `InvalidParams` saying so, and so is a `doc` that is not a doc; a reply too big to send is a tool error naming the part count, never cut |';

export const schema = withSize(splitTool(DOC, LOCAL));

export function handler(args, size) {
  checkDoc(args.doc, size);
  const budget = budgetOf(args);
  const value = budget === null ? splitReply(args) : sizedReply(args, budget);
  const reply = result(value, false, 'split');
  if (!reply.isError) return reply;
  // Refused whole, never cut: the error says how many parts there were.
  return toolError('too_large', `${reply.structuredContent.error.message}; the split has ${value.parts.length} parts, so cut at another level or send part of the doc`);
}
