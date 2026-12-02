// insert-markdown { markdown, after | before | at: 'end' } and replace-section { anchor, markdown, keep_heading? }:
// Markdown read with readMarkdown, as import_markdown reads it, put into the doc as blocks. Each new block
// without an id gets one as the ids tool gives it, unique in the doc; the import's notices come back with
// the op. after and before take a block id, a JSON pointer or a heading's #anchor, as the section tool
// does; replace-section swaps the blocks of the section that tool cuts, keeping the heading unless
// keep_heading is false. The edit lands as the doc's new block list, so the batch's checks still hold.
import { IMPORT_WORK, readMarkdown } from '@portable-doc/text';
import { eachBlock } from '../../cli/block-walk.js';
import { fillIds } from '../../cli/commands/ids.js';
import { place, pointerOf, section } from '../section.js';
import { SPLICED } from './patch.js';
import { isMap, isString, refusal } from './terms.js';

const invalid = (op, reason) => ({ ok: false, error: { code: 'invalid_op', op, reason } });
const fail = (code, target, name) => ({ ok: false, error: refusal(code, target, name) });
const PLACES = ['after', 'before', 'at'];

// The place `key` names, as { list, parent, from }; { held } for a block in no list (a figure's child); null for none.
// A #anchor no heading has also tries the block id after the #.
function placeOf(blocks, key) {
  const pointer = pointerOf(blocks, key) ?? (key.startsWith('#') && key.length > 1 ? pointerOf(blocks, key.slice(1)) : null);
  return pointer === null ? null : (place(blocks, pointer) ?? { held: true });
}

// Why the op's own fields are wrong, or null.
function badFields(op) {
  const rest = Object.keys(op).filter((k) => k !== 'op' && k !== 'markdown');
  if (!isString(op.markdown)) return 'markdown must be a string';
  if (op.op === 'replace-section') {
    if (rest.some((k) => k !== 'anchor' && k !== 'keep_heading')) return 'replace-section takes markdown, anchor and keep_heading if wanted';
    if (!isString(op.anchor) || op.anchor === '') return "anchor must be a heading's id, JSON pointer or #anchor";
    return !Object.hasOwn(op, 'keep_heading') || typeof op.keep_heading === 'boolean' ? null : 'keep_heading must be true or false';
  }
  if (rest.length !== 1 || !PLACES.includes(rest[0])) return 'insert-markdown takes markdown and one of after, before or at';
  if (rest[0] === 'at') return op.at === 'end' ? null : 'at takes only "end"';
  return isString(op[rest[0]]) && op[rest[0]] !== '' ? null : `${rest[0]} must be a block id, JSON pointer or #anchor`;
}

// The Markdown's blocks with fresh ids, and its notices, or a refusal.
function imported(blocks, op) {
  const read = readMarkdown(op.markdown);
  if (read.work > IMPORT_WORK.budget) return invalid(op, `markdown is past the import's work budget (${IMPORT_WORK.budget}); send it in smaller parts`);
  if (read.front?.keys) return invalid(op, "markdown opens with front matter, which sets a doc's title and meta; leave it out");
  if (read.blocks.length === 0) return invalid(op, 'markdown holds no blocks');
  const taken = [];
  eachBlock(blocks, (b) => isString(b.id) && b.id.trim() !== '' && taken.push({ type: 'paragraph', id: b.id }));
  fillIds({ blocks: [...taken, ...read.blocks] });
  return { ok: true, blocks: read.blocks, notices: read.notices };
}

// `list` at pointer `parent` with `count` blocks from `from` swapped for `items`, on copies along the way.
function splice(node, keys, from, count, items) {
  if (keys.length === 0) return [...node.slice(0, from), ...items, ...node.slice(from + count)];
  const copy = Array.isArray(node) ? [...node] : { ...node };
  copy[keys[0]] = splice(node[keys[0]], keys.slice(1), from, count, items);
  return copy;
}

const keysOf = (pointer) => pointer.slice(1).split('/').map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'));

// The first locked block in `cut`, nested ones too, or null.
function lockedIn(cut) {
  const hits = [];
  eachBlock(cut, (b) => b.locked === true && hits.push(b));
  return hits[0] ?? null;
}

export function lowerMarkdown(blocks, op) {
  const bad = badFields(op);
  if (bad !== null) return invalid(op, bad);
  let at;
  let count = 0;
  if (op.op === 'replace-section') {
    const cut = section(blocks, op.anchor);
    if (!cut.ok) return fail(cut.type === undefined ? 'block_not_found' : 'type_mismatch', op.anchor, op.op);
    const keep = op.keep_heading !== false;
    at = { parent: cut.value.parent, from: cut.value.from + (keep ? 1 : 0) };
    count = cut.value.to - at.from;
    const held = lockedIn(cut.value.blocks.slice(keep ? 1 : 0));
    if (held !== null) return fail('locked_block', isString(held.id) ? held.id : op.anchor, op.op);
  } else if (Object.hasOwn(op, 'at')) {
    at = { parent: '/blocks', from: blocks.length };
  } else {
    const key = Object.hasOwn(op, 'after') ? op.after : op.before;
    const found = placeOf(blocks, key);
    if (!found) return fail('block_not_found', key, op.op);
    if (found.held) return fail('constraint', 'blocks go before or after a block in a list, not a figure\'s child', op.op);
    at = { parent: found.parent, from: found.from + (Object.hasOwn(op, 'after') ? 1 : 0) };
  }
  const read = imported(blocks, op);
  if (!read.ok) return read;
  const next = splice({ blocks }, keysOf(at.parent), at.from, count, read.blocks).blocks;
  // Notice paths point into the doc as this op leaves it.
  const notices = read.notices.map((n) => (isString(n.path) ? { ...n, path: n.path.replace(/^\/blocks(?:\/(\d+))?/, (_, i) => `${at.parent}/${at.from + Number(i ?? 0)}`) } : n));
  const ids = read.blocks.map((b) => (isMap(b) ? b.id : null));
  return { ok: true, value: { op: op.op, [SPLICED]: next }, imported: { op: op.op, ids, notices } };
}
