// The section tool: one heading and the blocks after it in its own list (the doc's, or a section's, tab's or callout's body), so a doc too big for one reply is read a part at a time.
import { anchors } from '../cli/anchors.js';
import { toPlainText } from '@portable-doc/text';
import { eachBlock } from '../cli/block-walk.js';
import { minutes, wordCount } from '../cli/doc-stats.js';
import { isHeading, levelOf, outline } from '../cli/commands/outline.js';

// An echoed name stops at 100 UTF-16 units, one less where that would split a surrogate pair, so no half emoji is shown.
export const clip = (text) => text.slice(0, text.length > 100 && /[\ud800-\udbff]/.test(text[99]) && /[\udc00-\udfff]/.test(text[100]) ? 99 : 100);

/** The words for a section `id` that heads none, as section and render's section say them: `type` is what section gave. */
export function missed(id, type) {
  const named = JSON.stringify(clip(id));
  return type === undefined ? `no top-level block ${named}; section takes a top-level heading's id, anchor or /blocks/<n>` : `${named} is a block of type ${JSON.stringify(clip(type))}, not a heading; section takes a top-level heading`;
}

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const heading = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);

/** The JSON pointer of the first block, nested ones too, that `hit` accepts, or null. */
function pathOf(blocks, hit) {
  let found = null;
  eachBlock(blocks, (b, path) => {
    if (found === null && hit(b, path)) found = path;
  });
  return found;
}

/**
 * The pointer of the block `id` names: a block id (a top-level one first), a JSON pointer such as /blocks/2/blocks/0, or a
 * heading anchor such as #install, as render --heading-ids and outline --markdown write them, when no block id equals it. null when none.
 */
export function pointerOf(blocks, id) {
  if (id.startsWith('/')) {
    const n = /^\/blocks\/(0|[1-9][0-9]*)$/.exec(id);
    return n ? (Number(n[1]) < blocks.length ? id : null) : pathOf(blocks, (b, path) => path === id);
  }
  const top = blocks.findIndex((b) => isMap(b) && b.id === id);
  if (top !== -1) return `/blocks/${top}`;
  const nested = pathOf(blocks, (b) => b.id === id);
  if (nested !== null) return nested;
  const heads = outline(blocks);
  const at = anchors(heads).indexOf(id.replace(/^#/, ''));
  return at === -1 ? null : heads[at].path;
}

/** The list a block pointer sits in, as { list, parent, from }: parent the list's pointer, from the block's index in it. null when not in a list. */
export function place(blocks, pointer) {
  const m = pointer === null ? null : /^(.*)\/(0|[1-9][0-9]*)$/.exec(pointer);
  if (!m) return null;
  const keys = m[1].slice(1).split('/').map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'));
  const list = keys.reduce((n, k) => (typeof n === 'object' && n !== null && Object.hasOwn(n, k) ? n[k] : undefined), { blocks });
  return Array.isArray(list) && Number(m[2]) < list.length ? { list, parent: m[1], from: Number(m[2]) } : null;
}

/**
 * The section `id` heads: that heading and each block after it in its own list up to the next heading of the same or a
 * higher level (h1..h6 count by their name), as { ok: true, value: { blocks, from, to, next, parent, words, minutes, headings } }, from and to as
 * slice takes them in that list, parent the list's pointer (/blocks at the top, /blocks/2/blocks in a section), next the
 * id of the heading at `to` (its pointer when it has no id of its own) or null at the end of the list; words and minutes as stats counts them;
 * headings each heading inside it after the first, nested ones too, as outline lists them ({ level, text, path, id }), paths into the doc.
 * { ok: false, type } when `id` names no block in a list (type undefined) or a block that is not a heading.
 */
export function section(blocks, id) {
  const at = place(blocks, pointerOf(blocks, id));
  if (!at) return { ok: false };
  const { list, parent, from } = at;
  const b = list[from];
  if (!heading(b)) return { ok: false, type: isMap(b) ? String(b.type) : b === null ? 'null' : typeof b };
  const level = levelOf(b);
  let to = from + 1;
  while (to < list.length && !(heading(list[to]) && levelOf(list[to]) <= level)) to++;
  const own = to < list.length ? list[to].id : undefined;
  const ownAt = typeof own === 'string' && own !== '' ? place(blocks, pointerOf(blocks, own)) : null;
  const next = to === list.length ? null : ownAt && ownAt.list === list && ownAt.from === to ? own : `${parent}/${to}`;
  const cut = list.slice(from, to);
  const words = wordCount(toPlainText(cut));
  const headings = outline(cut)
    .filter((h) => h.path !== '/blocks/0')
    .map((h) => ({ ...h, path: h.path.replace(/^\/blocks\/(\d+)/, (_, i) => `${parent}/${Number(i) + from}`) }));
  return { ok: true, value: { blocks: cut, from, to, next, parent, words, minutes: minutes(words), headings } };
}
