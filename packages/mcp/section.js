// One section of a doc: a top-level heading and the blocks after it, up to the next top-level
// heading of the same or a higher level (h1 is the highest), so an agent can read a doc too big
// for one reply a section at a time. Headings nested inside other blocks do not end a section.
import { isHeading, levelOf } from '../cli/commands/outline.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const heading = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);
const POINTER = /^\/blocks\/(0|[1-9][0-9]*)$/;

/** The top-level index `id` names: /blocks/<n>, else the first top-level block with that id; -1 for none. */
function indexOf(blocks, id) {
  const pointer = POINTER.exec(id);
  if (pointer) return Number(pointer[1]) < blocks.length ? Number(pointer[1]) : -1;
  return blocks.findIndex((b) => isMap(b) && b.id === id);
}

/**
 * The section `id` names in `blocks`: { blocks, from, to }, from and to the top-level indexes of
 * its first and last block. { from: -1 } when id names no top-level block, { from, type } when it
 * names one that is not a heading.
 */
export function section(blocks, id) {
  const from = indexOf(blocks, id);
  if (from < 0) return { from };
  if (!heading(blocks[from])) return { from, type: isMap(blocks[from]) ? blocks[from].type : undefined };
  const level = levelOf(blocks[from]);
  let end = from + 1;
  while (end < blocks.length && !(heading(blocks[end]) && levelOf(blocks[end]) <= level)) end++;
  return { blocks: blocks.slice(from, end), from, to: end - 1 };
}
