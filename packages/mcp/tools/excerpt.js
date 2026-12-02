// SPDX-License-Identifier: Apache-2.0
// The excerpt MCP tool. tools.js lists this file as the tool excerpt, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { toExcerpt } from '@portable-doc/text';
import { sectionKey } from '../../cli/commands/excerpt.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 166;
export const help = 'a doc\'s first words on one line, for a meta description or a preview';
export const flow = 'packages/cli/commands/excerpt.js sectionKey + toExcerpt ─► { excerpt }';
export const readme = '| `excerpt` | `doc`, optional `words` (1 to 500, default 40 when neither is given), `chars` (20 to 1000), `section` (a top-level heading\'s id or anchor, `#anchor` too) | `{ excerpt }`, exactly what `portable-doc excerpt --json` writes for the doc: its first words on one line, ending in `…` when it cut, code, tables, the toc, images and dividers left out; given both lengths, the shorter cut wins; a length out of range, or a `section` the doc has not (naming the closest and every section), is `InvalidParams` |';

// A wrong argument as the error names it: a string clipped, an object or array by its kind.
const shownValue = (v) => (Array.isArray(v) ? 'an array' : typeof v === 'object' && v !== null ? 'an object' : typeof v === 'string' ? JSON.stringify(clip(v)) : String(v));

const RANGES = { words: [1, 500], chars: [20, 1000] };

export const schema = {
  annotations: LOCAL,
  description:
    "A PortableDoc's first words on one line, as portable-doc excerpt --json writes it, for a meta description, a feed item or a search snippet, without reading the whole doc. " +
    'Gives { excerpt }: the first words (40 when neither words nor chars is given) of the readable text, ending in … when it cut; code, tables, the toc, images and dividers are left out, a link keeps its words, a list its items\' words. ' +
    'chars cuts after a whole word so the line, … included, is at most that many characters; given both, the shorter cut wins. ' +
    'section excerpts only the blocks under the top-level heading with that id or anchor (#anchor too). A doc with no words gives an empty excerpt. ' +
    'A length out of range, or a section the doc has not, is InvalidParams naming it.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      words: { type: 'integer', minimum: 1, maximum: 500, description: 'at most this many words; 40 when neither words nor chars is given' },
      chars: { type: 'integer', minimum: 20, maximum: 1000, description: 'at most this many characters, … included, cut after a whole word' },
      section: { type: 'string', description: "a top-level heading's id or anchor (#anchor too): excerpt only the blocks under it" },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  for (const [name, [lo, hi]] of Object.entries(RANGES)) {
    const v = args[name];
    if (v !== undefined && !(Number.isInteger(v) && v >= lo && v <= hi)) throw bad(`${name} must be a whole number from ${lo} to ${hi}, not ${shownValue(v)}`);
  }
  if (args.section !== undefined && typeof args.section !== 'string') throw bad(`section must be a string: a top-level heading's id or anchor, not ${shownValue(args.section)}`);
  const words = args.words ?? (args.chars === undefined ? 40 : undefined);
  const want = { ...(words === undefined ? {} : { words }), ...(args.chars === undefined ? {} : { chars: args.chars }) };
  if (args.section !== undefined) {
    const cut = sectionKey(args.doc, args.section);
    if (cut.missing) throw bad(cut.missing);
    want.section = cut.key;
  }
  return result({ excerpt: toExcerpt(args.doc, want) }, false, 'excerpt');
}
