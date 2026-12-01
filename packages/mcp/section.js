// The section tool: a top-level heading and the blocks under it, so a long doc is read a part at a time.
import { isHeading, levelOf } from '../cli/commands/outline.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const heading = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);

/** The top-level index `id` names: a block's id, else a JSON pointer /blocks/<n>; -1 for neither. */
function indexOf(blocks, id) {
  const byId = blocks.findIndex((b) => isMap(b) && b.id === id);
  if (byId !== -1) return byId;
  const pointer = /^\/blocks\/(0|[1-9][0-9]*)$/.exec(id);
  return pointer && Number(pointer[1]) < blocks.length ? Number(pointer[1]) : -1;
}

/**
 * The section `id` heads: { blocks, from, to }, the heading and each top-level block after it up to
 * the next heading of the same or a higher level (h2 stops at h2 or h1), from and to being the
 * top-level indexes of its first and last block. null when `id` names no top-level heading.
 */
export function section(blocks, id) {
  const from = indexOf(blocks, id);
  if (from === -1 || !heading(blocks[from])) return null;
  const level = levelOf(blocks[from]);
  const next = blocks.findIndex((b, i) => i > from && heading(b) && levelOf(b) <= level);
  const end = next === -1 ? blocks.length : next;
  return { blocks: blocks.slice(from, end), from, to: end - 1 };
}
