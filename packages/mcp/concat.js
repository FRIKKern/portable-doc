// The concat tool: several docs joined into one, each id that would repeat renamed so the result validates.
import { eachBlock } from '../cli/block-walk.js';
import { relinkAnchors } from './relink-anchors.js';

export const MIN_DOCS = 2;
export const MAX_DOCS = 20;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
// The ids validate counts: a non-empty string id on a block the schema reaches.
const hasId = (b) => typeof b.id === 'string' && b.id !== '';

/**
 * One doc holding the blocks of `docs` in order, copied, with the first doc's own fields (title, meta, ...) kept.
 * A block id already used earlier becomes id-2, id-3, ..., the first not used anywhere in the result.
 * A doc whose own block was renamed has its #from links pointed at #to, so they reach the same block:
 * { doc, renamed: [{ from, to, path }], relinked: [{ from, to, path }] }, path the renamed id's JSON pointer,
 * or the changed link's block's.
 */
export function concat(docs) {
  const first = docs[0];
  const blocks = structuredClone(docs.flatMap(blocksOf));
  // Which doc each top-level block came from; per doc, the ids it has met and those it moved.
  const docOf = docs.flatMap((d, k) => blocksOf(d).map(() => k));
  const met = docs.map(() => new Set());
  const moves = docs.map(() => new Map());
  const own = isMap(first) ? structuredClone(Object.fromEntries(Object.entries(first).filter(([key]) => key !== 'blocks'))) : {};
  const taken = new Set();
  eachBlock(blocks, (b) => hasId(b) && taken.add(b.id));
  const seen = new Set();
  const renamed = [];
  eachBlock(blocks, (b, path) => {
    if (!hasId(b)) return;
    const k = docOf[Number(path.split('/')[2])];
    // A doc's #id links go to its first block of that id; a later repeat within the doc is not their target.
    const firstInDoc = !met[k].has(b.id);
    met[k].add(b.id);
    if (!seen.has(b.id)) return void seen.add(b.id);
    let n = 2;
    while (taken.has(`${b.id}-${n}`)) n++;
    const to = `${b.id}-${n}`;
    renamed.push({ from: b.id, to, path: `${path}/id` });
    if (firstInDoc) moves[k].set(b.id, to);
    taken.add(to);
    seen.add(to);
    b.id = to;
  });
  let start = 0;
  const relinked = docs.flatMap((d, k) => relinkAnchors(blocks, start, (start += blocksOf(d).length), moves[k]));
  return { doc: { ...own, blocks }, renamed, relinked };
}
