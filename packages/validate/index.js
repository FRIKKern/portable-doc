import schemaJson from '../../spec/blocks.schema.json' with { type: 'json' };

/** Freeze a JSON value and everything in it. Iterative, so depth does not matter. */
function deepFreeze(value) {
  const stack = [value];
  while (stack.length) {
    const v = stack.pop();
    if (typeof v !== 'object' || v === null || Object.isFrozen(v)) continue;
    Object.freeze(v);
    for (const x of Object.values(v)) stack.push(x);
  }
  return value;
}

// Frozen before it is compiled or handed out: validate and the Markdown fence guard read it
// while they run, so a caller that edits the exported schema must not change what they accept.
const blockSchema = deepFreeze(schemaJson);

export const CODES = Object.freeze([
  'not_a_doc',
  'block_not_object',
  'portable_text_block',
  'missing_required_field',
  'unknown_block_type',
  'wrong_field_type',
  'value_not_allowed',
  'duplicate_block_id',
  'too_deep',
]);

export const MAX_DEPTH = 100;
// Any value, block or not, nests at most this many JSON levels, counted from the
// doc root (the doc itself is level 1), so every valid doc can be written as JSON.
export const MAX_VALUE_DEPTH = 1000;
// A result keeps at most this many errors, the first found; `more` counts the rest.
export const MAX_ERRORS = 1000;

const KEYWORDS = new Set([
  '$schema', '$comment', 'title', 'description', 'definitions',
  'type', 'const', 'enum', 'minimum', 'maximum', 'required', 'properties', 'items',
  'allOf', 'anyOf', 'not', 'if', 'then', '$ref',
]);

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isPrimitive = (v) => v === null || typeof v !== 'object';

const TYPES = {
  object: isObject,
  array: Array.isArray,
  string: (v) => typeof v === 'string',
  boolean: (v) => typeof v === 'boolean',
  number: (v) => typeof v === 'number',
  integer: Number.isInteger,
  null: (v) => v === null,
};

const pointer = (path, key) => `${path}/${String(key).replaceAll('~', '~0').replaceAll('/', '~1')}`;
const unescape = (key) => key.replaceAll('~1', '/').replaceAll('~0', '~');
const error = (code, path, message) => ({ code, path, message });
// A shown string stops at 100 characters, as explain clips, so a 1 MB type or id is not repeated whole in a message.
// The cut backs off one unit rather than split a surrogate pair, so it never leaves half an emoji.
const clip = (text) => (text.length > 100 ? `${text.slice(0, /[\ud800-\udbff]/.test(text[99]) && /[\udc00-\udfff]/.test(text[100]) ? 99 : 100)}…` : text);
const show = (v) => (isObject(v) ? 'an object' : Array.isArray(v) ? 'an array' : typeof v === 'bigint' ? `${v}n` : typeof v === 'number' && !Number.isFinite(v) ? String(v) : JSON.stringify(typeof v === 'string' ? clip(v) : v));

const TOO_DEEP_VALUE = `values nest deeper than ${MAX_VALUE_DEPTH} levels`;

/**
 * The one way JSON depth is counted: every array and object is one level, a
 * scalar adds none, and `root` is level 1. Returns the deepest level reached,
 * at most `limit + 1`.
 *
 * Iterative, and each container is walked once per level it is reached at, so
 * neither depth nor a cycle can overflow the stack. A container past `limit` is
 * not entered. With `onTooDeep`, each such container, the first on its branch,
 * is passed to it by JSON pointer and the walk goes on; without it the walk
 * stops there, and no path is built. `skip` holds containers not to walk.
 * `expand(scalar)` gives values to walk in the scalar's own place, as a decoder
 * that swaps a string for the JSON in it would; a scalar it gives adds nothing.
 */
export function walkDepth(root, { limit = MAX_VALUE_DEPTH, skip, expand, onTooDeep } = {}) {
  const paths = typeof onTooDeep === 'function';
  const seen = new Map();
  const stack = [[root, 1, '']];
  let deepest = 0;
  while (stack.length) {
    const [value, level, path] = stack.pop();
    if (typeof value !== 'object' || value === null) {
      if (expand) for (const inner of [...expand(value)].reverse()) if (typeof inner === 'object' && inner !== null) stack.push([inner, level, path]);
      continue;
    }
    if (skip?.has(value)) continue;
    if (level > limit) {
      deepest = limit + 1;
      if (!paths) return deepest;
      onTooDeep(path);
      continue;
    }
    const at = seen.get(value);
    if (at === level || (at instanceof Set && at.has(level))) continue;
    if (at === undefined) seen.set(value, level);
    else if (at instanceof Set) at.add(level);
    else seen.set(value, new Set([at, level]));
    if (level > deepest) deepest = level;
    const keys = Array.isArray(value) ? null : Object.keys(value);
    for (let i = (keys ? keys.length : value.length) - 1; i >= 0; i--) {
      const key = keys ? keys[i] : i;
      const child = value[key];
      if (expand || (typeof child === 'object' && child !== null)) stack.push([child, level + 1, paths ? pointer(path, key) : '']);
    }
  }
  return deepest;
}

const isPortableText = (block) =>
  block._type === 'block' && ['children', 'markDefs', 'listItem'].some((key) => Object.hasOwn(block, key));

function resolver(root) {
  return (ref) => {
    const found = ref.startsWith('#')
      ? ref.slice(1).split('/').filter(Boolean).reduce((node, key) => (isObject(node) ? node[unescape(key)] : undefined), root)
      : undefined;
    if (!isObject(found)) throw new Error(`schema $ref ${ref} does not resolve`);
    return found;
  };
}

function audit(root, resolve) {
  const seen = new Set();
  const visit = (node, at) => {
    if (seen.has(node)) return;
    seen.add(node);
    if (!isObject(node)) throw new Error(`schema at ${at} is not an object`);
    for (const key of Object.keys(node)) {
      if (!key.startsWith('x-') && !KEYWORDS.has(key)) throw new Error(`unsupported schema keyword ${key} at ${at}`);
    }
    if ('enum' in node && !Array.isArray(node.enum)) throw new Error(`schema enum at ${at} is not an array`);
    for (const value of [node.const, ...(node.enum ?? [])]) {
      if (!isPrimitive(value)) throw new Error(`unsupported schema const or enum value ${JSON.stringify(value)} at ${at}`);
    }
    for (const type of [].concat(node.type ?? [])) {
      if (!Object.hasOwn(TYPES, type)) throw new Error(`unsupported schema type ${type} at ${at}`);
    }
    if ('$ref' in node) return visit(resolve(node.$ref), node.$ref);
    for (const [key, child] of Object.entries(node.properties ?? {})) visit(child, `${at}/properties/${key}`);
    for (const key of ['items', 'not', 'if', 'then']) if (key in node) visit(node[key], `${at}/${key}`);
    for (const key of ['allOf', 'anyOf']) (node[key] ?? []).forEach((child, i) => visit(child, `${at}/${key}/${i}`));
  };
  visit(root, '#');
}

export function compile(root) {
  const resolve = resolver(root);
  audit(root, resolve);
  const typeSchema = root.properties?.type;
  const deref = (node) => ('$ref' in node ? deref(resolve(node.$ref)) : node);
  const exactKeys = (value, keys) => {
    if (!isObject(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.length !== keys.length) return false;
    for (const key of keys) {
      const property = Object.getOwnPropertyDescriptor(value, key);
      if (!property?.enumerable || !Object.hasOwn(property, 'value')) return false;
    }
    for (const key of KEYWORDS) {
      if (!Object.hasOwn(value, key) && key in value) return false;
    }
    return true;
  };
  const dispatchType = (branch) => {
    if (!exactKeys(branch, ['if', 'then'])) return undefined;
    const condition = branch.if;
    if (!exactKeys(condition, ['properties', 'required']) || !Array.isArray(condition.required)
      || condition.required.length !== 1 || condition.required[0] !== 'type') return undefined;
    if (!exactKeys(condition.properties, ['type']) || !exactKeys(condition.properties.type, ['const'])) return undefined;
    return typeof condition.properties.type.const === 'string' ? condition.properties.type.const : undefined;
  };
  const typeDispatch = Array.isArray(root.allOf)
    ? root.allOf.reduce((dispatch, branch) => {
      if (dispatch === null) return null;
      const type = dispatchType(branch);
      if (type === undefined) return null;
      const matches = dispatch.get(type) ?? [];
      matches.push(branch);
      dispatch.set(type, matches);
      return dispatch;
    }, new Map())
    : null;

  // The JSON type of a const or enum value; typeof calls null an object.
  const kindOf = (v) => (v === null ? 'null' : typeof v);

  const accepts = (node, value) => {
    const target = deref(node);
    if (target.type) return [].concat(target.type).some((t) => TYPES[t](value));
    const options = 'const' in target ? [target.const] : target.enum;
    return !options || options.some((option) => (option === null ? value === null : kindOf(option) === typeof value));
  };

  // The JSON types the branches take, in branch order: each branch's type, or the type of its const or enum values.
  const shapeTypes = (branches) => {
    const types = new Set();
    for (const branch of branches) {
      const target = deref(branch);
      const options = target.type ? [].concat(target.type) : ('const' in target ? [target.const] : target.enum ?? []).map(kindOf);
      for (const type of options) types.add(type);
    }
    return [...types];
  };

  const trial = (value, node, path, depth) => {
    const out = { errors: [], ids: [], stopped: [] };
    check(value, node, path, out, depth);
    return out;
  };

  // One at a time: a spread of 200,000 entries overflows the call stack.
  const merge = (out, from) => {
    for (const e of from.errors) out.errors.push(e);
    for (const id of from.ids) out.ids.push(id);
    for (const block of from.stopped) out.stopped.push(block);
  };

  // The doc's own error list: past MAX_ERRORS an error is only counted.
  const capped = () => {
    const list = [];
    list.more = 0;
    list.push = (e) => (list.length < MAX_ERRORS ? Array.prototype.push.call(list, e) : list.more++, list.length);
    return list;
  };

  function check(value, node, path, out, depth) {
    if (isObject(value) && isPortableText(value)) return out.errors.push(error('portable_text_block', path, 'a Sanity Portable Text block (_type "block"), not a PortableDoc block'));
    const target = deref(node);
    if (target === root) return checkBlock(value, path, out, depth);
    checkNode(value, target, path, out, depth);
  }

  function checkBlock(value, path, out, depth) {
    if (depth === MAX_DEPTH) {
      out.stopped.push(value);
      return out.errors.push(error('too_deep', path, `blocks nest deeper than ${MAX_DEPTH}`));
    }
    if (!isObject(value)) return out.errors.push(error('block_not_object', path, `a block must be an object, got ${show(value)}`));
    if (typeof value.id === 'string' && value.id !== '') out.ids.push({ id: value.id, path: pointer(path, 'id') });
    checkNode(value, root, path, out, depth + 1);
  }

  function checkNode(value, node, path, out, depth) {
    if (node.type && !accepts(node, value)) {
      return out.errors.push(error('wrong_field_type', path, `expected ${[].concat(node.type).join(' or ')}, got ${show(value)}`));
    }
    if ('const' in node && value !== node.const) out.errors.push(error('value_not_allowed', path, `expected ${show(node.const)}, got ${show(value)}`));
    if (node.enum && !node.enum.includes(value)) {
      out.errors.push(node === typeSchema
        ? error('unknown_block_type', path, `${show(value)} is not a PortableDoc block type`)
        : error('value_not_allowed', path, `${show(value)} is not one of ${node.enum.map(show).join(', ')}`));
    }
    if (typeof value === 'number' && 'minimum' in node && value < node.minimum) out.errors.push(error('value_not_allowed', path, `${value} is below ${node.minimum}`));
    if (typeof value === 'number' && 'maximum' in node && value > node.maximum) out.errors.push(error('value_not_allowed', path, `${value} is above ${node.maximum}`));
    if (isObject(value)) {
      for (const key of node.required ?? []) {
        if (!Object.hasOwn(value, key)) out.errors.push(error('missing_required_field', pointer(path, key), `${key} is required`));
      }
      for (const [key, child] of Object.entries(node.properties ?? {})) {
        if (Object.hasOwn(value, key)) check(value[key], child, pointer(path, key), out, depth);
      }
    }
    if (Array.isArray(value) && node.items) for (let i = 0; i < value.length; i++) check(value[i], node.items, pointer(path, i), out, depth);
    let allOf = node.allOf ?? [];
    if (node === root && typeDispatch) {
      const typeProperty = isObject(value) ? Object.getOwnPropertyDescriptor(value, 'type') : undefined;
      if (!typeProperty) allOf = [];
      else if (Object.hasOwn(typeProperty, 'value')) allOf = typeDispatch.get(typeProperty.value) ?? [];
    }
    for (const child of allOf) check(value, child, path, out, depth);
    if (node.if && node.then && trial(value, node.if, path, depth).errors.length === 0) check(value, node.then, path, out, depth);
    if (node.anyOf) checkAnyOf(value, node.anyOf, path, out, depth);
    if (node.not && trial(value, node.not, path, depth).errors.length === 0) out.errors.push(error('value_not_allowed', path, `matches a shape the schema forbids here, got ${show(value)}`));
  }

  function checkAnyOf(value, branches, path, out, depth) {
    const trials = branches.map((branch) => ({ branch, result: trial(value, branch, path, depth) }));
    const pass = trials.find((t) => t.result.errors.length === 0);
    if (pass) return merge(out, pass.result);
    const fit = trials.find((t) => accepts(t.branch, value));
    if (!fit) return out.errors.push(error('wrong_field_type', path, `no allowed shape takes ${show(value)}; expected ${shapeTypes(branches).join(' or ')}`));
    merge(out, fit.result);
  }

  return function validate(doc) {
    if (!Array.isArray(doc) && !isObject(doc)) return { ok: false, errors: [error('not_a_doc', '', `a doc is an object with a blocks array, or a blocks array, got ${doc === undefined ? 'none' : show(doc)}`)] };
    if (isObject(doc) && !Array.isArray(doc.blocks)) return { ok: false, errors: [error('not_a_doc', '/blocks', `blocks must be an array, got ${Object.hasOwn(doc, 'blocks') ? show(doc.blocks) : 'none'}`)] };
    const base = Array.isArray(doc) ? '' : '/blocks';
    const out = { errors: capped(), ids: [], stopped: [] };
    const blocks = Array.isArray(doc) ? doc : doc.blocks;
    for (let i = 0; i < blocks.length; i++) check(blocks[i], root, pointer(base, i), out, 0);
    walkDepth(doc, { skip: new Set(out.stopped), onTooDeep: (path) => out.errors.push(error('too_deep', path, TOO_DEEP_VALUE)) });
    const first = new Map();
    for (const { id, path } of out.ids) {
      if (first.has(id)) out.errors.push(error('duplicate_block_id', path, `id ${show(id)} is already used at ${first.get(id)}`));
      else first.set(id, path);
    }
    if (!out.errors.length) return { ok: true };
    return out.errors.more ? { ok: false, errors: out.errors.slice(), more: out.errors.more } : { ok: false, errors: out.errors.slice() };
  };
}

export const validate = compile(blockSchema);

/** The PortableDoc block schema (spec/blocks.schema.json) that `validate` checks against. Deep-frozen. */
export { blockSchema };
