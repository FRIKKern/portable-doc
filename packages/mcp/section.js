// The section tool: one top-level heading and the blocks under it, so a doc too big for one reply is read a part at a time.
import { isHeading, levelOf } from '../cli/commands/outline.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const heading = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);

/** The top-level index `id` names: a block id, or a JSON pointer /blocks/<n>. -1 when no top-level block has it. */
function indexOf(blocks, id) {
  if (!id.startsWith('/')) return blocks.findIndex((b) => isMap(b) && b.id === id);
  const n = /^\/blocks\/(0|[1-9][0-9]*)$/.exec(id);
  return n && Number(n[1]) < blocks.length ? Number(n[1]) : -1;
}

/**
 * The section `id` heads: that heading and each block after it up to the next heading of the same or a higher
 * level (h1..h6 count by their name), as { ok: true, value: { blocks, from, to } }, from and to as slice takes them.
 * { ok: false, type } when `id` names no top-level block (type undefined) or a block that is not a heading.
 */
export function section(blocks, id) {
  const from = indexOf(blocks, id);
  if (from === -1) return { ok: false };
  if (!heading(blocks[from])) return { ok: false, type: isMap(blocks[from]) ? String(blocks[from].type) : blocks[from] === null ? 'null' : typeof blocks[from] };
  const level = levelOf(blocks[from]);
  let to = from + 1;
  while (to < blocks.length && !(heading(blocks[to]) && levelOf(blocks[to]) <= level)) to++;
  return { ok: true, value: { blocks: blocks.slice(from, to), from, to } };
}
