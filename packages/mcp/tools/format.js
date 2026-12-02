// SPDX-License-Identifier: Apache-2.0
// The format MCP tool. tools.js lists this file as the tool format, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { canonical } from '../../cli/canonical.js';
import { laidWith } from '../../cli/format-indent.js';
import { jsonSafe, jsonText } from '../../cli/shared.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 360;
export const help = "lay a doc's JSON out as portable-doc format writes it, type and id first in every block";
export const flow = 'packages/cli/canonical.js + format-indent.js ─► { text, changed }';
export const readme = "| `format` | `doc`, optional `canonical` (default `true`), optional `indent` (0 to 8 spaces, default 2) | `{ text, changed }`: `text` what `portable-doc format --canonical` writes for the doc (without `canonical`, `format`): two-space indent, a final newline, each block's `type` and `id` first, nested blocks too, and the envelope's `title`, `meta` and `blocks` first; only key order and layout change, never a value; `indent` 4 is `format --indent 4`, 0 one compact line; `changed` whether `text` differs from `JSON.stringify(doc, null, 2)` with its final newline; a `canonical` that is not a boolean, or an `indent` that is not a whole number from 0 to 8, is `InvalidParams` |";

export const schema = {
  annotations: LOCAL,
  description:
    "Lay a PortableDoc's JSON out as portable-doc format --canonical writes it, so JSON written by hand reads the same as a formatted file: two-space indent, a final newline, each block's type and id first (nested blocks too, inline nodes untouched), the envelope's title, meta and blocks first. Only key order and layout change, never a value. " +
    'Gives { text, changed }: text the laid-out JSON, changed whether it differs from JSON.stringify(doc, null, 2) with a final newline. canonical false keeps the keys in their order, as format without --canonical. indent sets the spaces per level (4 is format --indent 4); 0 gives one compact line.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      canonical: { type: 'boolean', default: true, description: "each block's type and id first, the envelope's title, meta and blocks first (default true)" },
      indent: { type: 'integer', minimum: 0, maximum: 8, default: 2, description: 'spaces per level, 2 by default; 0 is one compact line' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  const keys = Object.hasOwn(args, 'canonical') ? args.canonical : true;
  if (typeof keys !== 'boolean') throw bad(`canonical must be true or false, not ${JSON.stringify(keys)}`);
  const indent = Object.hasOwn(args, 'indent') ? args.indent : 2;
  if (!Number.isInteger(indent) || indent < 0 || indent > 8) throw bad(`indent must be a whole number from 0 to 8, not ${JSON.stringify(indent)}`);
  // canonical() reorders in place, so it works on a copy; JSON.parse keeps a "__proto__" key an own key.
  const copy = JSON.parse(JSON.stringify(args.doc));
  const doc = keys ? canonical(copy) : copy;
  const text = indent === 0 ? `${jsonSafe(JSON.stringify(doc))}\n` : laidWith(doc, ' '.repeat(indent));
  return result({ text, changed: text !== jsonText(args.doc) }, false, 'format');
}
