// The concat tool: several docs joined into one, every id that would repeat renamed, so the result validates.
import { eachBlock } from '../cli/commands/outline.js';

export const MIN_DOCS = 2;
export const MAX_DOCS = 20;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const idOf = (b) => (typeof b.id === 'string' && b.id !== '' ? b.id : null);

/**
 * `docs` joined into one doc: the blocks in order, the first doc's title and meta kept. Ids are walked as validate
 * counts them (blocks reached through the schema, slots and list item children too); an id seen before is renamed
 * to the first free id-2, id-3, ... Gives { doc, renamed: [{ from, to, path }] }, path the block's JSON pointer.
 */
export function concat(docs) {
  const taken = new Set();
  for (const doc of docs) eachBlock(blocksOf(doc), (b) => idOf(b) !== null && taken.add(b.id));
  const blocks = docs.flatMap((doc) => structuredClone(blocksOf(doc)));
  const seen = new Set();
  const renamed = [];
  eachBlock(blocks, (b, path) => {
    const id = idOf(b);
    if (id === null) return;
    if (!seen.has(id)) return void seen.add(id);
    let n = 2;
    while (taken.has(`${id}-${n}`)) n++;
    const to = `${id}-${n}`;
    taken.add(to);
    seen.add(to);
    b.id = to;
    renamed.push({ from: id, to, path });
  });
  const first = isMap(docs[0]) ? docs[0] : {};
  const doc = {
    ...(Object.hasOwn(first, 'title') ? { title: first.title } : {}),
    ...(Object.hasOwn(first, 'meta') ? { meta: structuredClone(first.meta) } : {}),
    blocks,
  };
  return { doc, renamed };
}
