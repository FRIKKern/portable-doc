// SPDX-License-Identifier: Apache-2.0
// The formats MCP tool. tools.js lists this file as the tool formats, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { formatList } from '../../cli/commands/formats.js';
import { LOCAL, result } from '../tool-kit.js';

export const order = 440;
export const help = 'list every format portable-doc reads and writes, with its endings and whether it round-trips';
export const flow = 'packages/cli/commands/formats.js formatList (import-formats.js + formats.js) ─► { formats }';
export const readme = '| `formats` | nothing | `{ formats: [{ id, name, ends, reads, writes, binary, browser }] }`, what `portable-doc formats --json` prints: every format import reads and render writes, one row per id from the two tables, `ends` its file endings, `binary` written as a file, not text, `browser` open in the playground; a format both read and written round-trips |';

export const schema = {
  annotations: LOCAL,
  description:
    'List every format portable-doc reads (import, convert) and writes (render, convert), one row per id, as { formats: [{ id, name, ends, reads, writes, binary, browser }] }, ' +
    'the list portable-doc formats --json prints. ends are the file endings without the dot; binary means it is written as a file, not text; browser means the playground opens or shows it. ' +
    'A format with reads and writes both true round-trips. Takes no arguments.',
  inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
};

export function handler() {
  return result({ formats: formatList() }, false, 'formats');
}
