// The concat tool: several docs joined into one, each id that would repeat renamed so the result validates.
import { eachBlock } from '../cli/block-walk.js';

export const MIN_DOCS = 2;
export const MAX_DOCS = 20;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
// The ids validate counts: a non-empty string id on a block the schema reaches.
const hasId = (b) => typeof b.id === 'string' && b.id !== '';

/**
 * One doc holding the blocks of `docs` in order, copied, with the first doc's own fields (title, meta, ...) kept.
 * A block id already used earlier becomes id-2, id-3, ..., the first not used anywhere in the result:
 * { doc, renamed: [{ from, to, path }] }, path the JSON pointer of the renamed block's id.
 */
export function concat(docs) {
  const first = docs[0];
  const blocks = structuredClone(docs.flatMap(blocksOf));
  const own = isMap(first) ? structuredClone(Object.fromEntries(Object.entries(first).filter(([key]) => key !== 'blocks'))) : {};
  const taken = new Set();
  eachBlock(blocks, (b) => hasId(b) && taken.add(b.id));
  const seen = new Set();
  const renamed = [];
  eachBlock(blocks, (b, path) => {
    if (!hasId(b)) return;
    if (!seen.has(b.id)) return void seen.add(b.id);
    let n = 2;
    while (taken.has(`${b.id}-${n}`)) n++;
    const to = `${b.id}-${n}`;
    renamed.push({ from: b.id, to, path: `${path}/id` });
    taken.add(to);
    seen.add(to);
    b.id = to;
  });
  return { doc: { ...own, blocks }, renamed };
}
