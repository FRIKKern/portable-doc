// The concat tool: several docs joined into one, each id that would repeat renamed so the result validates.
import { anchors } from '../cli/anchors.js';
import { eachBlock } from '../cli/block-walk.js';
import { outline } from '../cli/commands/outline.js';
import { relinkAnchors } from './relink-anchors.js';

export const MIN_DOCS = 2;
export const MAX_DOCS = 20;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
// The ids validate counts: a non-empty string id on a block the schema reaches.
const hasId = (b) => typeof b.id === 'string' && b.id !== '';

/**
 * One doc holding the blocks of `docs` in order, copied, with the first doc's own fields (title, meta, ...) kept.
 * A block id already used earlier becomes id-2, id-3, ..., the first not used anywhere in the result,
 * and each doc's own #links to an id renamed at its first block of that id follow it; so do its #links to one of
 * its headings whose anchor (render's headingIds: id, else text slug, -2 for a repeat) moves in the joined doc,
 * unless the name is also a block id of that doc, which the id rule alone decides:
 * { doc, renamed: [{ from, to, path }], relinked: [{ from, to, path }] }, paths JSON pointers
 * of the renamed id and of the changed link's block, and sources: [{ index, title, from, to }], each doc's
 * position in docs, its title or null, and the top-level block range slice takes for it in the joined doc.
 */
export function concat(docs) {
  const first = docs[0];
  const blocks = structuredClone(docs.flatMap(blocksOf));
  // Where each doc's top-level blocks start, the ids each has met, and its from → to for the renames links follow.
  const starts = [];
  docs.reduce((n, doc) => (starts.push(n), n + blocksOf(doc).length), 0);
  const docAt = (path) => starts.findLastIndex((s) => s <= Number(/^\/blocks\/(\d+)/.exec(path)[1]));
  const ids = docs.map(() => new Map());
  const firsts = docs.map(() => new Set());
  const own = isMap(first) ? structuredClone(Object.fromEntries(Object.entries(first).filter(([key]) => key !== 'blocks'))) : {};
  const taken = new Set();
  eachBlock(blocks, (b) => hasId(b) && taken.add(b.id));
  const seen = new Set();
  // Per id, the suffix its last rename took: taken only grows, so the next free one is never below it,
  // and a run of one repeated id costs one pass over its suffixes, not one pass each.
  const next = new Map();
  const renamed = [];
  eachBlock(blocks, (b, path) => {
    if (!hasId(b)) return;
    const d = docAt(path);
    const firstInDoc = !firsts[d].has(b.id);
    firsts[d].add(b.id);
    if (!seen.has(b.id)) return void seen.add(b.id);
    let n = next.get(b.id) ?? 2;
    while (taken.has(`${b.id}-${n}`)) n++;
    next.set(b.id, n);
    const to = `${b.id}-${n}`;
    renamed.push({ from: b.id, to, path: `${path}/id` });
    taken.add(to);
    seen.add(to);
    if (firstInDoc) ids[d].set(b.id, to);
    b.id = to;
  });
  // Each doc's heading anchors alone and in the joined doc, in the same order; an anchor that moved joins its map.
  const heads = outline(blocks);
  const joined = anchors(heads);
  const at = heads.map((h) => docAt(h.path));
  docs.forEach((doc, d) => {
    const own = new Set();
    eachBlock(blocksOf(doc), (b) => hasId(b) && own.add(b.id));
    const here = joined.filter((_, i) => at[i] === d);
    anchors(outline(blocksOf(doc))).forEach((name, i) => {
      if (name !== here[i] && !own.has(name)) ids[d].set(name, here[i]);
    });
  });
  const relinked = ids.flatMap((m, d) => relinkAnchors(blocks, starts[d], starts[d + 1] ?? blocks.length, m));
  const sources = docs.map((doc, index) => ({
    index,
    title: isMap(doc) && typeof doc.title === 'string' ? doc.title : null,
    from: starts[index],
    to: starts[index] + blocksOf(doc).length,
  }));
  return { doc: { ...own, blocks }, renamed, relinked, sources };
}
