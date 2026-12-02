// SPDX-License-Identifier: Apache-2.0
// The excerpt MCP tool. tools.js lists this file as the tool excerpt, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { toExcerpt } from '@portable-doc/text';
import { sectionKey } from '../../cli/commands/excerpt.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 186;
export const help = "give a doc's first words on one line, for a meta description or a feed";
export const flow = 'packages/cli/commands/excerpt.js sectionKey + @portable-doc/text toExcerpt ─► { excerpt }';
export const readme = '| `excerpt` | `doc`, `words` (optional, 1 to 500, default 40 when neither is given), `chars` (optional, 20 to 1000), `section` (optional top-level heading id or anchor, `#anchor` too) | `{ excerpt }`: the doc\'s first words on one line, ending in `…` when it cut, exactly as `portable-doc excerpt --json` writes it: code, tables, the toc, images and dividers left out, a link its words, a list its items\' words; `chars` counts `…` and graphemes and cuts after a whole word, and given both the shorter cut wins; `section` takes only the blocks under that heading; a doc with no words gives `""`; a length out of range, or a `section` the doc has not (naming the closest and every section), is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    "Give a PortableDoc's first words on one line, for a meta description, a feed item or a search snippet, as portable-doc excerpt --json writes it, without reading the whole doc. " +
    'Gives { excerpt }, ending in … when it cut; code, tables, the toc, images and dividers are left out, a link keeps its words and a list its items\' words. ' +
    'words (1 to 500) and chars (20 to 1000, … included, cut after a whole word) set the length; given both the shorter cut wins; neither means 40 words. ' +
    'section (a top-level heading id or anchor, #anchor too) takes only the blocks under that heading. A doc with no words gives "".',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      words: { type: 'integer', minimum: 1, maximum: 500, description: 'at most this many words (40 when neither words nor chars is given)' },
      chars: { type: 'integer', minimum: 20, maximum: 1000, description: 'at most this many characters, … included, cut after a whole word' },
      section: { type: 'string', description: 'only the blocks under the top-level heading with this id or anchor (#anchor too)' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

const show = (v) => (typeof v === 'string' ? JSON.stringify(clip(v)) : JSON.stringify(v) ?? String(v));

/** The excerpt reply for `args`: { excerpt }, as portable-doc excerpt --json gives it for one doc. */
export function excerptReply(args) {
  const has = (k) => Object.hasOwn(args, k);
  const want = { ...(has('words') ? { words: args.words } : has('chars') ? {} : { words: 40 }), ...(has('chars') ? { chars: args.chars } : {}) };
  for (const [k, lo, hi] of [['words', 1, 500], ['chars', 20, 1000]]) {
    if (has(k) && !(Number.isInteger(args[k]) && args[k] >= lo && args[k] <= hi)) throw bad(`${k} must be a whole number from ${lo} to ${hi}, not ${show(args[k])}`);
  }
  if (has('section')) {
    if (typeof args.section !== 'string') throw bad(`section must be a heading id or anchor, not ${show(args.section)}`);
    const cut = sectionKey(args.doc, args.section);
    if (cut.missing) throw bad(cut.missing);
    want.section = cut.key;
  }
  return { excerpt: toExcerpt(args.doc, want) };
}

export const handler = (args, size) => (checkDoc(args.doc, size), result(excerptReply(args), false, 'excerpt'));
