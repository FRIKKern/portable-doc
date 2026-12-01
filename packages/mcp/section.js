// The section tool: one top-level heading and the blocks under it, so a doc too big for one reply is read a part at a time.
import { anchors } from '../cli/anchors.js';
import { isHeading, levelOf, outline } from '../cli/commands/outline.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const heading = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);

/**
 * The top-level heading whose page anchor is `anchor`, as render --heading-ids and outline --markdown write them:
 * every heading, nested ones too, counts toward the -2, -3 of a repeat. -1 when no top-level heading has it.
 */
function byAnchor(blocks, anchor) {
  const heads = outline(blocks);
  const at = anchors(heads).indexOf(anchor);
  const top = at === -1 ? null : /^\/blocks\/([0-9]+)$/.exec(heads[at].path);
  return top ? Number(top[1]) : -1;
}

/** The top-level index `id` names: a block id, a JSON pointer /blocks/<n>, or a heading anchor such as #install. -1 when none. */
function indexOf(blocks, id) {
  if (!id.startsWith('/')) {
    const at = blocks.findIndex((b) => isMap(b) && b.id === id);
    return at !== -1 ? at : byAnchor(blocks, id.replace(/^#/, ''));
  }
  const n = /^\/blocks\/(0|[1-9][0-9]*)$/.exec(id);
  return n && Number(n[1]) < blocks.length ? Number(n[1]) : -1;
}

/**
 * The section `id` heads: that heading and each block after it up to the next heading of the same or a higher
 * level (h1..h6 count by their name), as { ok: true, value: { blocks, from, to, next } }, from and to as slice takes
 * them, next the id of the heading at `to` (its /blocks/<n> when it has no id of its own) or null at the end of the doc.
 * { ok: false, type } when `id` names no top-level block (type undefined) or a block that is not a heading.
 */
export function section(blocks, id) {
  const from = indexOf(blocks, id);
  if (from === -1) return { ok: false };
  if (!heading(blocks[from])) return { ok: false, type: isMap(blocks[from]) ? String(blocks[from].type) : blocks[from] === null ? 'null' : typeof blocks[from] };
  const level = levelOf(blocks[from]);
  let to = from + 1;
  while (to < blocks.length && !(heading(blocks[to]) && levelOf(blocks[to]) <= level)) to++;
  const own = to < blocks.length ? blocks[to].id : undefined;
  const next = to === blocks.length ? null : typeof own === 'string' && own !== '' && indexOf(blocks, own) === to ? own : `/blocks/${to}`;
  return { ok: true, value: { blocks: blocks.slice(from, to), from, to, next } };
}
