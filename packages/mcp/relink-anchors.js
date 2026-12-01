// After concat renames a clashing id, each joined doc's own #links to it follow the rename.
import { addresses } from '../cli/link-list.js';

// The top-level block index an address's block path starts at: /blocks/<i>/...
const topOf = (path) => Number(/^\/blocks\/(\d+)/.exec(path)?.[1]);

/**
 * Rewrite, in place, each address under `blocks[start..end)` that is exactly #<from> for a `from` in
 * `ids` (Map from → to) to #<to>: link marks, link nodes and an action's href alike.
 * [{ from, to, path }], path the JSON pointer of the changed link's block.
 */
export function relinkAnchors(blocks, start, end, ids) {
  const out = [];
  if (!ids.size) return out;
  for (const a of addresses(blocks)) {
    const top = topOf(a.path);
    if (!(top >= start && top < end) || !a.href.startsWith('#')) continue;
    const from = a.href.slice(1);
    if (!ids.has(from)) continue;
    const to = ids.get(from);
    for (const set of a.sets) set(`#${to}`);
    out.push({ from, to, path: a.path });
  }
  return out;
}
