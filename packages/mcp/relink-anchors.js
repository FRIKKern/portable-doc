// After concat renames a block id, the doc that block came from still links to the old #id; this points
// those links at the new id. Only the doc's own top-level blocks are touched: other docs keep their links.
import { addresses } from '../cli/link-list.js';

/**
 * Rewrite each `#from` link (link marks, link nodes, an action's href, ...) under blocks[start..end) to `#to`,
 * for each [from, to] in `moves`. Gives [{ from, to, path }], path the JSON pointer of the link's block in the
 * whole `blocks`. A link to an id not in `moves`, or to anything but a bare #fragment, is left alone.
 */
export function relinkAnchors(blocks, start, end, moves) {
  const relinked = [];
  if (moves.size === 0) return relinked;
  for (const link of addresses(blocks.slice(start, end))) {
    if (!link.href.startsWith('#')) continue;
    const from = link.href.slice(1);
    if (!moves.has(from)) continue;
    const to = moves.get(from);
    for (const set of link.sets) set(`#${to}`);
    // addresses numbers the slice from 0; the joined doc numbers it from start.
    relinked.push({ from, to, path: link.path.replace(/^\/blocks\/(\d+)/, (_, i) => `/blocks/${Number(i) + start}`) });
  }
  return relinked;
}
