// The playground's Fields pane, its pure part: the fields of one block, read from its type's
// properties in the block schema the validator checks against, and a change to one field written
// back as that block alone, so the rest of the JSON text stays as typed.
import { blockSchema } from '@portable-doc/validate';
import { indentOf } from './editing.js';
import { parseJson, rangeOfPointer } from './parse.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isBlock = (v) => isMap(v) && typeof v.type === 'string';
// Every block has these; the form shows what makes this type of block what it is.
const SHARED = new Set(['type', 'id', 'locked', 'role']);
// Fields a person looks for first, in this order; the rest follow as the schema lists them.
const FIRST = ['src', 'href', 'title', 'text', 'alt', 'width', 'height'];
const unescape = (token) => token.replace(/~1/g, '/').replace(/~0/g, '~');
const own = (o, key) => (isMap(o) && Object.hasOwn(o, key) ? o[key] : undefined);

/** The schema of a block type, an old name too, or null. */
function schemaOf(type) {
  const defs = blockSchema.definitions ?? {};
  return own(defs.blocks, type) ?? own(defs.aliases, type) ?? null;
}

// How a property is edited: { kind: 'text' | 'number' | 'checkbox' | 'select' | 'read-only', ... }.
function kindOf(prop) {
  if (!isMap(prop)) return { kind: 'read-only' };
  const branches = Array.isArray(prop.anyOf) ? prop.anyOf : [prop];
  if (branches.every((b) => Array.isArray(own(b, 'enum')))) return { kind: 'select', options: [...new Set(branches.flatMap((b) => b.enum))] };
  const types = new Set();
  for (const b of branches) {
    if (Array.isArray(own(b, 'enum'))) continue;
    if (!isMap(b) || b.$ref !== undefined || b.type === undefined) types.add('object');
    else for (const t of [b.type].flat()) types.add(t);
  }
  if (types.has('array') || types.has('object')) return { kind: 'read-only' };
  const numeric = types.has('number') || types.has('integer');
  if (types.has('string')) return { kind: 'text', numeric };
  if (numeric) return { kind: 'number' };
  if (types.has('boolean')) return { kind: 'checkbox' };
  return { kind: 'read-only' };
}

// Whether a value already there can be edited as `kind` without losing it.
function fits(field, value) {
  if (value === undefined) return true;
  if (field.kind === 'text') return typeof value === 'string' || (field.numeric && typeof value === 'number');
  if (field.kind === 'number') return typeof value === 'number';
  if (field.kind === 'checkbox') return typeof value === 'boolean';
  if (field.kind === 'select') return field.options.includes(value);
  return true;
}

/** A value shown on a read-only line: nested blocks and content are counted, not drawn. */
export function shownOf(value) {
  if (value === undefined) return '(not set)';
  if (Array.isArray(value)) return `${value.length} ${value.length === 1 ? 'item' : 'items'}`;
  if (isMap(value)) return `${Object.keys(value).length} ${Object.keys(value).length === 1 ? 'field' : 'fields'}`;
  const text = JSON.stringify(value);
  return text.slice(0, 60) === text ? text : `${text.slice(0, 60)}…`;
}

/**
 * The fields of `block` its type's schema lists, the shared ones (type, id, locked, role) left out:
 * [{ key, kind, value, options?, numeric? }]. A value the field cannot hold as typed is read-only.
 * [] for a block type the schema does not know.
 */
export function fieldsOf(block) {
  if (!isBlock(block)) return [];
  const props = own(schemaOf(block.type), 'properties');
  if (!isMap(props)) return [];
  const keys = Object.keys(props).filter((key) => !SHARED.has(key));
  const ordered = [...FIRST.filter((key) => keys.includes(key)), ...keys.filter((key) => !FIRST.includes(key))];
  return ordered.map((key) => {
    const field = { key, ...kindOf(props[key]), value: own(block, key) };
    return fits(field, field.value) ? field : { key, kind: 'read-only', value: field.value };
  });
}

/** The value a field's input means: '' clears it (undefined); a text field that may hold a number takes one typed as a number. */
export function valueOf(field, input) {
  if (field.kind === 'checkbox') return Boolean(input);
  if (field.kind === 'select') return input === '' ? undefined : field.options[Number(input)];
  if (typeof input !== 'string' || input.trim() === '') return undefined;
  if (field.kind === 'number') return Number.isFinite(Number(input)) ? Number(input) : input;
  if (field.numeric && /^-?\d+(\.\d+)?$/.test(input.trim())) return Number(input);
  return input;
}

/** The value at JSON pointer `pointer` in `doc`, or undefined. */
function at(doc, pointer) {
  let node = doc;
  for (const token of String(pointer).split('/').slice(1).map(unescape)) {
    if (!(isMap(node) || Array.isArray(node)) || !Object.hasOwn(node, token)) return undefined;
    node = node[token];
  }
  return node;
}

/** The path of the block `doc` holds at `pointer`, or of the nearest one around it (/blocks/2 for /blocks/2/level). null when none. */
export function blockPathOf(doc, pointer) {
  if (typeof pointer !== 'string') return null;
  const tokens = pointer.split('/').slice(1);
  for (let n = tokens.length; n > 0; n -= 1) {
    const path = `/${tokens.slice(0, n).join('/')}`;
    const node = at(doc, path);
    if (isBlock(node) && schemaOf(node.type) !== null && Array.isArray(at(doc, `/${tokens.slice(0, n - 1).join('/')}`.replace(/^\/$/, '')))) return path;
  }
  return null;
}

/** The block at `path` in `doc`, or null. */
export function blockAt(doc, path) {
  const block = path ? at(doc, path) : undefined;
  return isBlock(block) ? block : null;
}

const under = (errors, path) => errors.filter((e) => e.path === path || String(e.path).startsWith(`${path}/`)).map((e) => ({ path: e.path, text: e.text }));

/**
 * `text` with the block at `path` given `value` for `key` (undefined drops the key). Only the block's
 * own text changes: it is laid out again with the text's indent, at its place's depth. `check(doc)`
 * lists the doc's errors ({ path, text }); a change that brings the block a new one is refused with it.
 * { text, start, end, replacement } (start..end the old block's place) or { error }.
 */
export function setField(text, path, key, value, check = () => []) {
  return setBlock(
    text,
    path,
    (block) => {
      const next = { ...block };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    },
    check,
    key,
  );
}

/**
 * `text` with the block at `path` replaced by `change(block)` (the block as the text holds it now),
 * laid out and checked as setField does; `what` names the change in a refusal. A change that returns
 * { error } is refused with it. { text, start, end, replacement } or { error }.
 */
export function setBlock(text, path, change, check = () => [], what = 'the change') {
  const parsed = parseJson(text);
  if (!parsed.ok) return { error: 'the JSON does not parse; fix it first' };
  const block = blockAt(parsed.value, path);
  const range = block ? rangeOfPointer(text, path) : null;
  let there;
  try {
    there = range ? JSON.parse(text.slice(range.start, range.end)) : undefined;
  } catch {
    there = undefined;
  }
  if (!block || JSON.stringify(there) !== JSON.stringify(block)) return { error: 'the block is no longer in the JSON' };
  const next = change(block);
  if (!isBlock(next)) return { error: next?.error ?? `${what} refused` };
  const lineStart = text.lastIndexOf('\n', range.start - 1) + 1;
  const pad = /^[ \t]*/.exec(text.slice(lineStart, range.start))[0];
  const indent = indentOf(text);
  const replacement = indent === '' ? JSON.stringify(next) : JSON.stringify(next, null, indent).split('\n').join(`\n${pad}`);
  const out = text.slice(0, range.start) + replacement + text.slice(range.end);
  const seen = under(check(parsed.value), path).map((e) => `${e.path} ${e.text}`);
  const fresh = under(check(parseJson(out).value), path).filter((e) => {
    const i = seen.indexOf(`${e.path} ${e.text}`);
    if (i === -1) return true;
    seen.splice(i, 1);
    return false;
  });
  if (fresh.length) return { error: `${what} refused: ${fresh[0].text}` };
  return { text: out, start: range.start, end: range.end, replacement };
}
