// Barkpark's Patch.lost_locked_descendant/2 (api/lib/barkpark/portable_doc/patch.ex): the first
// template-locked block nested in `old` that `next` does not keep. Kept means it still exists,
// unchanged, in the same child list of the same parent, in the same order as the other locked blocks
// there; its index may shift. A place names a child list: the ids of the blocks above it (an id-less one
// by its index) and the key of each list on the way down. turn-into refuses an op that loses one.
import { byBytes } from './js.js';
import { canonical, get, isMap, isString, same } from './terms.js';
import { blockId, visibleAlias, visibleContainer } from './tree.js';

/** { id } of the first locked descendant of `old` that `next` loses, or null when every one is kept. */
export function lostLockedDescendant(old, next) {
  const before = lockedDescendants(old, []);
  const kept = lockedDescendants(next, []);
  const keptAt = new Map();
  for (const entry of kept.toReversed()) keptAt.set(canonical(blockId(entry.block)), entry);
  const ids = new Set(before.map((e) => canonical(blockId(e.block))));
  const orderBefore = lockedOrder(before, ids);
  const orderAfter = lockedOrder(kept, ids);
  for (const entry of before) {
    const id = blockId(entry.block);
    const at = keptAt.get(canonical(id));
    const order = (map) => JSON.stringify(map.get(entry.place) ?? null);
    if (!isString(id) || !at || at.place !== entry.place || !same(at.block, entry.block) || order(orderBefore) !== order(orderAfter)) return { id };
  }
  return null;
}

function lockedOrder(entries, ids) {
  const out = new Map();
  for (const e of entries) {
    const id = canonical(blockId(e.block));
    if (ids.has(id)) out.set(e.place, [...(out.get(e.place) ?? []), id]);
  }
  return out;
}

function lockedDescendants(block, place, out = []) {
  for (const [slot, children] of childSlots(block)) {
    children.forEach((child, index) => {
      const at = [...place, slot];
      if (isMap(child) && get(child, 'locked') === true) out.push({ place: JSON.stringify(at), block: child });
      lockedDescendants(child, [...at, stepName(child, index)], out);
    });
  }
  return out;
}

function stepName(child, index) {
  const id = blockId(child);
  return isString(id) && id !== '' ? id : { index };
}

// Every child list of a block: the visible ones the ops walk, and a widget's slots (a callout body, a
// card's slots), which hold element blocks.
function childSlots(block) {
  if (!isMap(block)) return [];
  const c = visibleContainer(block);
  const visible = !c
    ? []
    : c.kind === 'blocks'
      ? [[c.key, c.list]]
      : c.kind === 'figure'
        ? [['child', [c.child]]]
        : c.kind === 'steps'
          ? c.list.flatMap((row, i) => {
              const alias = isMap(row) ? visibleAlias(row) : null;
              return alias ? [[['steps', i, alias[0]], alias[1]]] : [];
            })
          : c.kind === 'tabs'
            ? c.list.flatMap((row, i) => (isMap(row) && Array.isArray(get(row, 'blocks')) ? [[['tabs', i, 'blocks'], row.blocks]] : []))
            : c.list.flatMap((column, i) => (Array.isArray(column) ? [[['columns', i, 'column'], column]] : []));
  const slots = get(block, 'slots');
  const widget = isMap(slots)
    ? Object.keys(slots)
        .sort(byBytes)
        .filter((name) => Array.isArray(slots[name]))
        .map((name) => [['slots', name], slots[name]])
    : [];
  return [...visible, ...widget];
}
