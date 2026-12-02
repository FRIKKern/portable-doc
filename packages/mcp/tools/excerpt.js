// SPDX-License-Identifier: Apache-2.0
// The excerpt MCP tool. tools.js lists this file as the tool excerpt, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { toExcerpt } from '@portable-doc/text';
import { sectionKey } from '../../cli/commands/excerpt.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 310;
export const help = "give a doc's first words on one line, for a meta description, feed or search snippet";
export const flow = 'packages/cli/commands/excerpt.js + toExcerpt ─► { excerpt }';
export const readme = "| `excerpt` | `doc`, optional `words` (1 to 500; 40 when neither `words` nor `chars` is given), optional `chars` (20 to 1000), optional `section` (a top-level heading's id or anchor, `#install` too) | `{ excerpt }`, the line `portable-doc excerpt --json` writes for the doc: the first words of its readable text on one line, ending in `…` when it cut, code, tables, the toc, images and dividers left out, a link keeping its words and a list its items' words; `chars` counts `…` and graphemes and cuts after a whole word, never inside an emoji, and given both the shorter cut wins; `section` excerpts only the blocks under that heading; a doc with no words gives `''`; a `words` or `chars` out of range or not a whole number, or a `section` the doc has not (naming the closest and every section), is `InvalidParams` |";

export const schema = {
  annotations: LOCAL,
  description:
    "Give a PortableDoc's first words on one line, as portable-doc excerpt --json does, for a meta description, a feed item or a search snippet, without reading the whole doc. " +
    "Gives { excerpt }: the first words of the doc's readable text, ending in … when it cut; code, tables, the toc, images and dividers are left out, a link keeps its words and a list its items' words. " +
    'words (1 to 500) sets how many words, 40 when neither words nor chars is given; chars (20 to 1000) caps the characters, … included, cut after a whole word and never inside an emoji; given both, the shorter cut wins. ' +
    "section (a top-level heading's id or anchor, #install too) excerpts only the blocks under that heading. A doc with no words gives ''.",
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      words: { type: 'integer', minimum: 1, maximum: 500, description: 'at most this many words (40 when neither words nor chars is given)' },
      chars: { type: 'integer', minimum: 20, maximum: 1000, description: 'at most this many characters, … included, cut after a whole word' },
      section: { type: 'string', description: "only the blocks under the top-level heading with this id or anchor, such as install or #install" },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  const words = Object.hasOwn(args, 'words') ? args.words : Object.hasOwn(args, 'chars') ? undefined : 40;
  const want = { ...(words === undefined ? {} : { words }), ...(Object.hasOwn(args, 'chars') ? { chars: args.chars } : {}) };
  if (Object.hasOwn(args, 'section') && typeof args.section !== 'string') throw bad('section must be a heading id or anchor, such as install');
  try {
    toExcerpt([], want);
  } catch (error) {
    if (error instanceof TypeError) throw bad(`${error.message.replace(/^toExcerpt: /, '')}, not ${JSON.stringify(error.message.includes('chars') ? args.chars : args.words)}`);
    throw error;
  }
  let options = want;
  if (Object.hasOwn(args, 'section')) {
    const cut = sectionKey(args.doc, args.section);
    if (cut.missing) throw bad(cut.missing);
    options = { ...want, section: cut.key };
  }
  return result({ excerpt: toExcerpt(args.doc, options) }, false, 'excerpt');
}
