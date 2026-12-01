// add-item { id, text, after? } and check-item { id, item, checked }: one item of a list block,
// as a patch-block of its items, so every other item and field is kept. add-item appends a plain-text
// item (after item `after` when given, counting from 0); check-item ticks or clears item `item` of a
// task list (task: true), giving that item a checked field and keeping its words. remove-item { id, item }
// drops item `item`; move-item { id, item, to } moves it so it ends at index `to`, the others kept in order.
import { exactKeys, get, isMap, isString, refusal } from './terms.js';
import { blocksWithId } from './tree.js';

const LIST_TYPES = ['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'numbered_list', 'ordered-list'];
const invalid = (op) => ({ ok: false, error: { code: 'invalid_op', op } });
const isIndex = (n, length) => Number.isInteger(n) && n >= 0 && n < length;

function listItems(blocks, op) {
  const found = blocksWithId(blocks, op.id);
  const fail = (code) => ({ refused: { ok: false, error: refusal(code, op.id, op.op) } });
  if (found.length === 0) return fail('block_not_found');
  if (found.length > 1) return fail('duplicate_id');
  if (!LIST_TYPES.includes(found[0].type)) return fail('type_mismatch');
  const items = get(found[0], 'items') ?? [];
  return Array.isArray(items) ? { list: found[0], items } : { refused: invalid(op) };
}

const patched = (id, items) => ({ ok: true, value: { op: 'patch-block', id, patch: { items } } });

export function lowerAddItem(blocks, op) {
  const { id, text } = op;
  const keys = Object.hasOwn(op, 'after') ? ['op', 'id', 'text', 'after'] : ['op', 'id', 'text'];
  if (!exactKeys(op, keys) || !isString(id) || id === '' || !isString(text)) return invalid(op);
  const { list, items, refused } = listItems(blocks, op);
  if (refused) return refused;
  const at = Object.hasOwn(op, 'after') ? op.after + 1 : items.length;
  if (Object.hasOwn(op, 'after') && !isIndex(op.after, items.length)) return invalid(op);
  const words = [{ type: 'text', value: text }];
  const item = list.task === true ? { content: words, checked: false } : words;
  return patched(id, [...items.slice(0, at), item, ...items.slice(at)]);
}

export function lowerCheckItem(blocks, op) {
  const { id, item, checked } = op;
  if (!exactKeys(op, ['op', 'id', 'item', 'checked']) || !isString(id) || id === '' || typeof checked !== 'boolean') return invalid(op);
  const { list, items, refused } = listItems(blocks, op);
  if (refused) return refused;
  if (list.task !== true) return { ok: false, error: refusal('type_mismatch', id, 'check-item') };
  if (!isIndex(item, items.length)) return invalid(op);
  const old = items[item];
  const ticked = isMap(old) ? { ...old, checked } : Array.isArray(old) ? { content: old, checked } : { text: String(old), checked };
  return patched(id, items.map((v, i) => (i === item ? ticked : v)));
}

export function lowerRemoveItem(blocks, op) {
  const { id, item } = op;
  if (!exactKeys(op, ['op', 'id', 'item']) || !isString(id) || id === '') return invalid(op);
  const { items, refused } = listItems(blocks, op);
  if (refused) return refused;
  if (!isIndex(item, items.length)) return invalid(op);
  return patched(id, items.filter((_, i) => i !== item));
}

export function lowerMoveItem(blocks, op) {
  const { id, item, to } = op;
  if (!exactKeys(op, ['op', 'id', 'item', 'to']) || !isString(id) || id === '') return invalid(op);
  const { items, refused } = listItems(blocks, op);
  if (refused) return refused;
  if (!isIndex(item, items.length) || !isIndex(to, items.length)) return invalid(op);
  const rest = items.filter((_, i) => i !== item);
  return patched(id, [...rest.slice(0, to), items[item], ...rest.slice(to)]);
}
