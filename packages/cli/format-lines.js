// SPDX-License-Identifier: Apache-2.0
// The layout `format --lines` writes: each envelope key on its own line, and each top-level block
// as one line of compact JSON inside the blocks array, so a git diff names the block that changed.

import { jsonSafe, jsonText } from './shared.js';

const line = (value) => jsonSafe(JSON.stringify(value));

/** A list of blocks, one per line at `pad` plus two spaces; `[]` when empty. */
const list = (blocks, pad) => (blocks.length ? `[\n${blocks.map((b) => `${pad}  ${line(b)}`).join(',\n')}\n${pad}]` : '[]');

/** The doc's text in the --lines layout: keys in their order, a final newline; it parses to the same value. */
export function linesText(doc) {
  if (Array.isArray(doc)) return `${list(doc, '')}\n`;
  if (typeof doc !== 'object' || doc === null) return jsonText(doc);
  const keys = Object.entries(doc).map(([k, v]) => `  ${line(k)}: ${k === 'blocks' && Array.isArray(v) ? list(v, '  ') : line(v)}`);
  return keys.length ? `{\n${keys.join(',\n')}\n}\n` : '{}\n';
}
