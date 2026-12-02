// SPDX-License-Identifier: Apache-2.0
// The toc MCP tool. tools.js lists this file as the tool toc, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { tocReply, tocTool } from '../toc.js';
import { DOC, LOCAL, checkDoc, result } from '../tool-kit.js';

export const order = 190;
export const help = 'write or refresh the toc block from the headings';
export const flow = 'toc.js ─► packages/cli/commands/toc.js writeToc on a copy ─► { doc, changed, path, toc }';
export const readme = '| `toc` | `doc`, optional `depth` (a whole number from 1 to 6), optional `numbered` (default `false`), optional `insert` (default `false`) | `{ doc, changed, path, toc }`, the doc `portable-doc toc` prints, on a copy: the first `toc` block\'s `items` (nested ones too) become every heading, nested ones too, each `{ text, level, anchor }`, the anchor the heading\'s `id` or the slug `render` with heading ids gives it; `changed` is `false` when the block was already current, what `portable-doc toc --check` judges; `path` is the block\'s JSON pointer and `toc` the block; `depth` and `numbered: true` set its `depth` and `numbered`, as `--depth` and `--numbered` do; a doc with no `toc` block is `InvalidParams` saying to add one, and `insert: true` adds one after its first top-level heading, or at the top, as the CLI does; a doc the new toc leaves invalid is a tool error `{ error, errors, more }`; a `doc` that is not a doc is `InvalidParams` |';

export const schema = tocTool(DOC, LOCAL);

export function handler(args, size) {
  checkDoc(args.doc, size);
  const reply = tocReply(args);
  return result(reply.value, !reply.ok, 'toc');
}
