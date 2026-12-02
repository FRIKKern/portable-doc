// SPDX-License-Identifier: Apache-2.0
// The upgrade MCP tool. tools.js lists this file as the tool upgrade, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { currentNames } from '@portable-doc/text';
import { changes as renamed } from '../../cli/commands/upgrade.js';
import { DOC, LOCAL, checkDoc, result } from '../tool-kit.js';

export const order = 110;
export const help = 'move fields under old names to their current names';
export const flow = '@portable-doc/text currentNames ─► { doc, changes, dropped }';
export const readme = '| `upgrade` | `doc` | `{ doc, changes, dropped }`, as `portable-doc upgrade` writes it: the doc with each field stored under an old name (a heading\'s `text`, a code block\'s `code`, ...) moved to its current name, `changes` `[{ path, from, to }]` for each object whose keys moved, as `portable-doc upgrade --json` lists them, and `dropped` `[{ path, name, field }]` for each value that lost to the current name; a doc with no old names gives `changes: []` and the doc as it was; a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    "Move each field a PortableDoc stores under an old name (a heading's text, a code block's code, ...) to its current name, by the rule every renderer reads it with, as portable-doc upgrade does, so the doc renders the same. " +
    'Gives { doc, changes, dropped }: changes [{ path, from, to }] the place of each object whose keys moved, from the old names it lost and to the current ones it gained, as portable-doc upgrade --json lists them; dropped [{ path, name, field }] each value that lost to the current name. A doc with no old names gives changes: [] and the doc as it was.',
  inputSchema: {
    type: 'object',
    properties: { doc: DOC },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  const dropped = [];
  const doc = currentNames(args.doc, (d) => dropped.push(d));
  return result({ doc, changes: renamed(args.doc, doc), dropped }, false, 'upgrade');
}
