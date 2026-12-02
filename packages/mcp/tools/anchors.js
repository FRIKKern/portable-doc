// SPDX-License-Identifier: Apache-2.0
// The anchors MCP tool. tools.js lists this file as the tool anchors, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { toPlainText } from '@portable-doc/text';
import { anchors } from '../../cli/anchors.js';
import { distance } from '../../cli/explain-words.js';
import { eachBlock, outline } from '../../cli/commands/outline.js';
import { clip } from '../section.js';
import { DOC, LOCAL, checkDoc, result } from '../tool-kit.js';

export const order = 95;
export const help = "list a doc's heading anchors and block ids; given the doc before, name each removed one";
export const flow = 'packages/cli/anchors.js anchors + block ids ─► { anchors: [{ anchor, kind, text, path }], removed?: [{ anchor, was, closest }] }';
export const readme = '| `anchors` | `doc`, optional `before` (the doc before an edit) | `{ anchors: [{ anchor, kind, text, path }] }`, every name a `#link` can reach in the doc, in document order: each heading\'s anchor as `render --heading-ids` writes it (`kind: \'heading\'`, `text` its plain text) and each other block\'s id (`kind: \'id\'`, `text` its first 100 characters of plain text); with `before`, also `removed: [{ anchor, was, closest }]`, each anchor `before` had and `doc` lacks, `was` its text then and `closest` the new anchor now likely its new name (a new heading at the same path, else the nearest new anchor by spelling) or `null`, so an agent adds a redirect note or keeps the old id; the same docs give `removed: []`; a `doc` or `before` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'List every name a #link can reach in a PortableDoc: each heading anchor, as render --heading-ids and outline --anchors write it, and each other block id, nested blocks too. ' +
    "Gives { anchors: [{ anchor, kind, text, path }] } in document order: anchor such as install (the link #install), kind 'heading' or 'id', text the heading's plain text (or the block's first 100 characters), path its JSON pointer. " +
    'With before, the doc as it was before an edit, also gives removed: [{ anchor, was, closest }]: each anchor before had and doc lacks, was its text then, closest the new anchor now that is likely its new name (a new heading at the same path, else the nearest new anchor by spelling) or null. ' +
    'Call it after renaming headings or restructuring, so links from other docs to a lost anchor get a redirect note or the old id is kept. The same docs give removed: [].',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      before: { ...DOC, description: 'The doc before the edit, the same shape; gives removed' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

// The longest anchor compared by spelling, and the most pairs compared in one call, so a doc with
// thousands of renamed headings stays linear in practice; past either, closest falls back to null.
const MAX_SPELL = 100;
const MAX_PAIRS = 200_000;

/** Every #link name in `doc`, in document order, each once: [{ anchor, kind, text, path }]. */
export function listAnchors(doc) {
  const blocks = blocksOf(doc);
  const heads = outline(blocks);
  const names = anchors(heads);
  const headAt = new Map(heads.map((h, i) => [h.path, { anchor: names[i], text: h.text }]));
  const seen = new Set();
  const out = [];
  eachBlock(blocks, (b, path) => {
    const head = headAt.get(path);
    if (head) {
      if (!seen.has(head.anchor)) out.push({ anchor: head.anchor, kind: 'heading', text: head.text, path });
      seen.add(head.anchor);
    } else if (typeof b?.id === 'string' && b.id.trim() !== '' && !seen.has(b.id)) {
      seen.add(b.id);
      out.push({ anchor: b.id, kind: 'id', text: clip(toPlainText([b]).trim()), path });
    }
  });
  return out;
}

/** Each anchor of `before` gone from `after`: [{ anchor, was, closest }]. */
export function removedAnchors(before, after) {
  const had = new Set(before.map((a) => a.anchor));
  const has = new Set(after.map((a) => a.anchor));
  const fresh = after.filter((a) => !had.has(a.anchor));
  const freshHeadAt = new Map(fresh.filter((a) => a.kind === 'heading').map((a) => [a.path, a.anchor]));
  let pairs = 0;
  const nearest = (name) => {
    if (name.length > MAX_SPELL) return null;
    let best = null;
    let bestD = Infinity;
    for (const a of fresh) {
      if (a.anchor.length > MAX_SPELL || ++pairs > MAX_PAIRS) continue;
      const d = distance(name, a.anchor);
      if (d < bestD) [best, bestD] = [a.anchor, d];
    }
    // Close enough to be a rename: one name holds the other, or at most half the longer one's letters differ.
    if (best === null) return null;
    const holds = best.startsWith(name) || name.startsWith(best);
    return holds || bestD <= Math.floor(Math.max(name.length, best.length) / 2) ? best : null;
  };
  return before
    .filter((a) => !has.has(a.anchor))
    .map((a) => ({ anchor: a.anchor, was: a.text, closest: (a.kind === 'heading' && freshHeadAt.get(a.path)) || nearest(a.anchor) }));
}

export function handler(args, size) {
  checkDoc(args.doc, size);
  const now = listAnchors(args.doc);
  if (!Object.hasOwn(args, 'before')) return result({ anchors: now }, false, 'anchors');
  checkDoc(args.before, size, 'before');
  return result({ anchors: now, removed: removedAnchors(listAnchors(args.before), now) }, false, 'anchors');
}
