// add-item { id, text, after? } and check-item { id, item, checked }: one item of a list block,
// as a patch-block of its items, so every other item and field is kept. add-item appends a plain-text
// item (after item `after` when given, counting from 0); check-item ticks or clears item `item` of a
// task list (task: true), giving that item a checked field and keeping its words. remove-item { id, item }
// drops item `item`; move-item { id, item, to } moves it so it ends at index `to`, the others kept in order.
import { get, isMap, isString, refusal } from './terms.js';
import { blocksWithId } from './tree.js';

// A refused op keeps code invalid_op and says in reason how to fix it.
const LIST_TYPES = ['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'numbered_list', 'ordered-list'];
const invalid = (op, reason) => ({ ok: false, error: { code: 'invalid_op', op, reason } });
const isIndex = (n, length) => Number.isInteger(n) && n >= 0 && n < length;
const joined = (names) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

// Why the op's fields are wrong, or null: each of `keys` once, `optional` may be left out, nothing else.
function fieldsReason(op, keys, optional = []) {
  const extra = Object.keys(op).find((k) => k !== 'op' && !keys.includes(k) && !optional.includes(k));
  const missing = keys.find((k) => !Object.hasOwn(op, k));
  const takes = `${op.op} takes ${joined(keys)}${optional.length ? `, and ${joined(optional)} if wanted` : ''}`;
  if (extra !== undefined) return `${takes}; got extra field ${extra}`;
  if (missing !== undefined) return `${takes}; missing ${missing}`;
  return isString(op.id) && op.id !== '' ? null : 'id must be a non-empty string';
}

// Why `n` is no index of the `length` items of list `id`, for field `field`.
function rangeReason(field, n, length, id) {
  if (length === 0) return `list ${id} has no items, so no ${field} can name one`;
  const count = `${length} item${length === 1 ? '' : 's'}`;
  if (Number.isInteger(n) && n >= length) return `${field} ${n} is past the ${count} of list ${id}; ${field} counts from 0, so 0 to ${length - 1}`;
  return `${field} must be a whole number from 0 to ${length - 1}`;
}

function listItems(blocks, op) {
  const found = blocksWithId(blocks, op.id);
  const fail = (code) => ({ refused: { ok: false, error: refusal(code, op.id, op.op) } });
  if (found.length === 0) return fail('block_not_found');
  if (found.length > 1) return fail('duplicate_id');
  if (!LIST_TYPES.includes(found[0].type)) return fail('type_mismatch');
  const items = get(found[0], 'items') ?? [];
  return Array.isArray(items) ? { list: found[0], items } : { refused: invalid(op, `list ${op.id} has an items field that is not an array`) };
}

const patched = (id, items) => ({ ok: true, value: { op: 'patch-block', id, patch: { items } } });

export function lowerAddItem(blocks, op) {
  const { id, text } = op;
  const bad = fieldsReason(op, ['id', 'text'], ['after']) ?? (isString(text) ? null : 'text must be a string');
  if (bad) return invalid(op, bad);
  const { list, items, refused } = listItems(blocks, op);
  if (refused) return refused;
  const at = Object.hasOwn(op, 'after') ? op.after + 1 : items.length;
  if (Object.hasOwn(op, 'after') && !isIndex(op.after, items.length)) return invalid(op, rangeReason('after', op.after, items.length, id));
  const words = [{ type: 'text', value: text }];
  const item = list.task === true ? { content: words, checked: false } : words;
  return patched(id, [...items.slice(0, at), item, ...items.slice(at)]);
}

export function lowerCheckItem(blocks, op) {
  const { id, item, checked } = op;
  const bad = fieldsReason(op, ['id', 'item', 'checked']) ?? (typeof checked === 'boolean' ? null : `checked must be true or false, got ${JSON.stringify(checked) ?? String(checked)}`);
  if (bad) return invalid(op, bad);
  const { list, items, refused } = listItems(blocks, op);
  if (refused) return refused;
  if (list.task !== true) return { ok: false, error: refusal('type_mismatch', id, 'check-item') };
  if (!isIndex(item, items.length)) return invalid(op, rangeReason('item', item, items.length, id));
  const old = items[item];
  const ticked = isMap(old) ? { ...old, checked } : Array.isArray(old) ? { content: old, checked } : { text: String(old), checked };
  return patched(id, items.map((v, i) => (i === item ? ticked : v)));
}

export function lowerRemoveItem(blocks, op) {
  const { id, item } = op;
  const bad = fieldsReason(op, ['id', 'item']);
  if (bad) return invalid(op, bad);
  const { items, refused } = listItems(blocks, op);
  if (refused) return refused;
  if (!isIndex(item, items.length)) return invalid(op, rangeReason('item', item, items.length, id));
  return patched(id, items.filter((_, i) => i !== item));
}

export function lowerMoveItem(blocks, op) {
  const { id, item, to } = op;
  const bad = fieldsReason(op, ['id', 'item', 'to']);
  if (bad) return invalid(op, bad);
  const { items, refused } = listItems(blocks, op);
  if (refused) return refused;
  if (!isIndex(item, items.length)) return invalid(op, rangeReason('item', item, items.length, id));
  if (!isIndex(to, items.length)) return invalid(op, rangeReason('to', to, items.length, id));
  const rest = items.filter((_, i) => i !== item);
  return patched(id, [...rest.slice(0, to), items[item], ...rest.slice(to)]);
}
