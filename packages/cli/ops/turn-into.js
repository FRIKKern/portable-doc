// turn-into: an acknowledged conversion of one block into another type (seam 2 rule 3). A port of
// Barkpark's Patch.TurnInto (api/lib/barkpark/portable_doc/patch/turn_into.ex), the source of its
// semantics until the flip (Z9), pinned by its op golden.
//
//     { "op": "turn-into", "id": "b9", "type": "quote", "map": { "content": "content" }, "drops": ["align"] }
//
// Each type with a contract declares the fields a conversion may write and the binding modes it
// carries. map copies source paths (dotted, a.b) to declared target paths; binding carries over when
// both types share its mode. Every other stored field is lost, and drops must list exactly those
// losses, sorted, or the op is refused. The new block is { id, type, …mapped fields }. id names the
// block anywhere in the tree; an optional section narrows it to a direct child of that section.
// Refusals, in Patch's shapes: id not a non-empty string, or a section that is not a string, is
// invalid_op; no such block (or section) is block_not_found; the id on more than one block is
// duplicate_id; a locked block, or a block holding one the conversion would drop, change or move, is
// locked_block; a type with no contract, an unsafe or missing map path, or a drops that is not the loss
// ledger is constraint with Barkpark's message.
import { ABSENT, byBytes, fetch } from './js.js';
import { lostLockedDescendant } from './locks.js';
import { get, isMap, isString, refusal } from './terms.js';
import { blockId, lockedAtId, patchAuthoredIds, transform } from './tree.js';

const VERB = 'turn-into';

// type: [the fields a conversion into it may write, the binding modes it carries]
const CONTRACTS = {
  heading: [['heading', 'text', 'content', 'level', 'align', 'label'], ['text']],
  paragraph: [['text', 'content', 'align'], ['text', 'rich']],
  figure: [['caption', 'child', 'src', 'alt', 'width', 'height', 'fit', 'crop'], ['media']],
  image: [['src', 'alt', 'width', 'height'], ['media']],
  action: [['href', 'label', 'priority', 'size', 'style'], ['link']],
  quote: [['attribution', 'cite', 'text', 'content'], ['text', 'rich']],
  callout: [['title', 'tone', 'text', 'content', 'slots.body', 'collapsed', 'collapsible'], ['text', 'rich']],
  cards: [['items', 'slots.title', 'slots.body', 'slots.media', 'slots.action'], []],
};

const RESERVED = ['id', 'type', 'binding'];
const UNSAFE = ['__proto__', 'constructor', 'prototype'];
const SEGMENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
const MAP_SHAPE = 'map must be an object of source and destination paths';

const ok = (value) => ({ ok: true, value });
const fail = (code, target) => ({ ok: false, error: refusal(code, target, VERB) });
const invalid = (op) => ({ ok: false, error: { code: 'invalid_op', op } });
const refuse = (message) => fail('constraint', message);

/** Apply one turn-into op to a block list. */
export function turnInto(blocks, op) {
  const id = get(op, 'id');
  if (!isString(id) || id === '') return invalid(op);
  if (patchAuthoredIds(blocks).filter((x) => x === id).length > 1) return fail('duplicate_id', id);
  if (lockedAtId(blocks, id)) return fail('locked_block', id);
  const section = fetch(op, 'section');
  if (section === ABSENT) return settle(transform(blocks, id, step((target) => convert(target, op))), id);
  if (!isString(section)) return invalid(op);
  const r = transform(
    blocks,
    section,
    step((parent) => {
      const children = get(parent, 'blocks');
      const index = Array.isArray(children) ? children.findIndex((c) => isMap(c) && Object.hasOwn(c, 'id') && c.id === id) : -1;
      if (index < 0) return fail('block_not_found', id);
      const converted = convert(children[index], op);
      return converted.ok ? ok({ ...parent, blocks: children.with(index, converted.value) }) : converted;
    }),
  );
  return settle(r, id);
}

const step = (fun) => (target) => {
  const r = fun(target);
  return r.ok ? { list: [r.value], flag: false } : { list: [target], flag: r };
};

const settle = (r, id) => (!r ? fail('block_not_found', id) : r.flag || ok(r.list));

function convert(block, op) {
  const map = fetch(op, 'map');
  const p = plan(block, get(op, 'type'), map === ABSENT ? {} : map);
  if (!p.ok) return p;
  const drops = get(op, 'drops');
  if (!(Array.isArray(drops) && drops.length === p.drops.length && drops.every((d, i) => d === p.drops[i]))) {
    return refuse('turn-into needs the exact sorted loss ledger');
  }
  const next = { ...p.fields, id: blockId(block), type: op.type };
  const lost = lostLockedDescendant(block, next);
  return lost ? fail('locked_block', lost.id) : ok(next);
}

// The mapped fields, the carried binding and the sorted loss ledger.
function plan(block, targetType, map) {
  const source = contract(get(block, 'type'), 'source');
  if (!source.ok) return source;
  const target = contract(targetType, 'target');
  if (!target.ok) return target;
  if (!isMap(map)) return refuse(MAP_SHAPE);
  const mapped = mapFields(block, map, target.fields);
  if (!mapped.ok) return mapped;
  let { fields } = mapped;
  const { kept } = mapped;
  if (Object.hasOwn(block, 'binding') && carriesBinding(block.binding, source.modes, target.modes)) {
    fields = { ...fields, binding: block.binding };
    kept.add('binding');
  }
  return { ok: true, fields, drops: losses(block, kept, '').sort(byBytes) };
}

function contract(type, side) {
  if (!isString(type) || !Object.hasOwn(CONTRACTS, type)) return refuse(`the ${side} block type has no conversion contract`);
  const [fields, modes] = CONTRACTS[type];
  return { ok: true, fields, modes };
}

function mapFields(block, map, targetFields) {
  let fields = {};
  const kept = new Set(['id', 'type']);
  const written = new Set();
  for (const from of Object.keys(map).sort(byBytes)) {
    const to = map[from];
    const parts = pathParts(from);
    if (parts === null || RESERVED.includes(parts[0]) || !targetFields.includes(to) || written.has(to)) {
      return refuse('map needs a safe source and a unique path declared by the target');
    }
    const value = read(block, parts);
    if (value === ABSENT) return refuse('each mapped source path must name an existing field');
    fields = write(fields, to.split('.'), value);
    kept.add(from);
    written.add(to);
  }
  return { ok: true, fields, kept };
}

function pathParts(path) {
  if (!isString(path)) return null;
  const parts = path.split('.');
  return parts.every((p) => SEGMENT.test(p) && !UNSAFE.includes(p)) ? parts : null;
}

function read(value, parts) {
  let at = value;
  for (const part of parts) {
    at = fetch(at, part);
    if (at === ABSENT) return ABSENT;
  }
  return at;
}

function write(fields, [key, ...rest], value) {
  if (rest.length === 0) return { ...fields, [key]: value };
  const inner = get(fields, key);
  return { ...fields, [key]: write(isMap(inner) ? inner : {}, rest, value) };
}

function carriesBinding(binding, source, target) {
  if (!isMap(binding)) return false;
  const fieldOk = pathParts(get(binding, 'field')) !== null;
  const fallbackOk = !Object.hasOwn(binding, 'fallback') || isString(binding.fallback);
  const modeOk = Object.hasOwn(binding, 'mode')
    ? isString(binding.mode) && source.includes(binding.mode) && target.includes(binding.mode)
    : source.length > 0 && source.every((m) => target.includes(m));
  return fieldOk && fallbackOk && modeOk;
}

// Each unmapped field, or whole unmapped subtree. A dot or backslash in a stored key is escaped so it
// cannot read as a mapped path.
function losses(fields, kept, prefix) {
  return Object.keys(fields).flatMap((key) => {
    const path = prefix + key.replaceAll('\\', '\\\\').replaceAll('.', '\\.');
    if (kept.has(path)) return [];
    if (isMap(fields[key]) && [...kept].some((k) => k.startsWith(`${path}.`))) return losses(fields[key], kept, `${path}.`);
    return [path];
  });
}
