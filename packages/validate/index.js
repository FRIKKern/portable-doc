import schemaJson from '#block-schema';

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
  'type', 'const', 'enum', 'minimum', 'maximum', 'pattern',
  'required', 'properties', 'additionalProperties', 'items',
  'allOf', 'anyOf', 'not', 'if', 'then', '$ref',
]);

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isPrimitive = (v) => v === null || typeof v !== 'object';
const UNREADABLE = Symbol('unreadable');
// The playground also loads this module in the browser, where there is no proxy test.
const isProxy = typeof process === 'object' ? process?.getBuiltinModule?.('node:util')?.types.isProxy : undefined;

function ownProperty(value, key, enumerable = true) {
  try {
    const property = Object.getOwnPropertyDescriptor(value, key);
    return property && (!enumerable || property.enumerable) ? property : undefined;
  } catch {
    return UNREADABLE;
  }
}

function dataValue(property) {
  if (property === undefined) return undefined;
  return Object.hasOwn(property, 'value') ? property.value : UNREADABLE;
}

function containerType(value) {
  if (value === null || typeof value !== 'object') return undefined;
  if (isProxy?.(value)) return UNREADABLE;
  try {
    if (Array.isArray(value)) return 'array';
    const prototype = Object.getPrototypeOf(value);
    if (prototype === null || prototype === Object.prototype) return 'object';
    if (isProxy?.(prototype) || Object.getPrototypeOf(prototype) !== null) return UNREADABLE;
    // Object.prototype from another realm has its own Object constructor.
    const ctor = dataValue(ownProperty(prototype, 'constructor', false));
    if (typeof ctor === 'function' && !isProxy?.(ctor)
      && dataValue(ownProperty(ctor, 'prototype', false)) === prototype
      && Function.prototype.toString.call(ctor) === 'function Object() { [native code] }') return 'object';
  } catch {
    return UNREADABLE;
  }
  return UNREADABLE;
}

function containerKeys(value, array, length) {
  try {
    if (!array) return Object.keys(value);
    if (!Number.isInteger(length) || length < 0 || length >= 2 ** 32) return UNREADABLE;
    return Object.getOwnPropertyNames(value).filter((key) => {
      const index = Number(key);
      return Number.isInteger(index) && index >= 0 && index < length && String(index) === key;
    });
  } catch {
    return UNREADABLE;
  }
}

const arrayLength = (value) => dataValue(ownProperty(value, 'length', false));

const TYPES = {
  object: isObject,
  array: Array.isArray,
  string: (v) => typeof v === 'string',
  boolean: (v) => typeof v === 'boolean',
  number: Number.isFinite,
  integer: Number.isInteger,
  null: (v) => v === null,
};

function pointer(path, key) {
  const text = String(key);
  return path + '/' + (text.includes('~') || text.includes('/') ? text.replaceAll('~', '~0').replaceAll('/', '~1') : text);
}
const unescape = (key) => key.replaceAll('~1', '/').replaceAll('~0', '~');
const error = (code, path, message) => ({ code, path, message });
// A shown string stops at 100 characters, as explain clips, so a 1 MB type or id is not repeated whole in a message.
// The cut backs off one unit rather than split a surrogate pair, so it never leaves half an emoji.
const clip = (text) => (text.length > 100 ? `${text.slice(0, /[\ud800-\udbff]/.test(text[99]) && /[\udc00-\udfff]/.test(text[100]) ? 99 : 100)}…` : text);
function show(value) {
  if (value === UNREADABLE) return 'an accessor or unreadable property';
  if (value !== null && typeof value === 'object') return containerType(value) === 'array' ? 'an array' : 'an object';
  if (typeof value === 'function') return 'a function';
  if (typeof value === 'symbol') return 'a symbol';
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value);
  return JSON.stringify(typeof value === 'string' ? clip(value) : value);
}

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
export function walkDepth(root, options) {
  return scanDepth(root, options);
}

function scanDepth(root, { limit = MAX_VALUE_DEPTH, skip, expand, onTooDeep } = {}, unreadable, stopped) {
  const paths = typeof onTooDeep === 'function' || unreadable !== undefined;
  const seen = new Map();
  const stack = [[root, 1, '']];
  let deepest = 0;
  while (stack.length) {
    const [value, level, path] = stack.pop();
    if (stopped?.has(path)) continue;
    if (value === UNREADABLE) {
      unreadable?.(path);
      continue;
    }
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
    const type = containerType(value);
    const array = type === 'array';
    const keys = type === UNREADABLE ? UNREADABLE : containerKeys(value, array, array ? arrayLength(value) : undefined);
    if (keys === UNREADABLE) {
      unreadable?.(path);
      continue;
    }
    for (let i = keys.length - 1; i >= 0; i--) {
      const key = keys[i];
      const child = dataValue(ownProperty(value, key, !array));
      if (expand || child === UNREADABLE || (typeof child === 'object' && child !== null)) stack.push([child, level + 1, paths ? pointer(path, key) : '']);
    }
  }
  return deepest;
}

const isPortableText = (block) =>
  dataValue(ownProperty(block, '_type')) === 'block' && ['children', 'markDefs', 'listItem'].some((key) => ownProperty(block, key) !== undefined);

function resolver(root) {
  const resolved = root === blockSchema ? new Map() : undefined;
  return (ref) => {
    const cached = resolved?.get(ref);
    if (cached) return cached;
    const found = ref.startsWith('#')
      ? ref.slice(1).split('/').filter(Boolean).map(unescape).reduce((node, key) => (isObject(node) && Object.hasOwn(node, key) ? node[key] : undefined), root)
      : undefined;
    if (!isObject(found)) throw new Error(`schema $ref ${ref} does not resolve`);
    resolved?.set(ref, found);
    return found;
  };
}

function audit(root, resolve, conditionType) {
  const patterns = new WeakMap();
  const propertyEntries = new WeakMap();
  const conditions = new WeakMap();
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
    if ('pattern' in node) {
      if (typeof node.pattern !== 'string') throw new Error(`schema pattern at ${at} is not a string`);
      try {
        patterns.set(node, new RegExp(node.pattern, 'u'));
      } catch (cause) {
        throw new Error(`invalid schema pattern at ${at}`, { cause });
      }
    }
    if ('$ref' in node) return visit(resolve(node.$ref), node.$ref);
    if ('additionalProperties' in node && typeof node.additionalProperties !== 'boolean') {
      visit(node.additionalProperties, `${at}/additionalProperties`);
    }
    const entries = Object.entries(node.properties ?? {});
    // Only the published schema is deep-frozen. A caller's schema can change.
    if (root === blockSchema) {
      propertyEntries.set(node, entries);
      if (node.if) conditions.set(node, conditionType(node.if));
    }
    for (const [key, child] of entries) visit(child, `${at}/properties/${key}`);
    for (const key of ['items', 'not', 'if', 'then']) if (key in node) visit(node[key], `${at}/${key}`);
    for (const key of ['allOf', 'anyOf']) (node[key] ?? []).forEach((child, i) => visit(child, `${at}/${key}/${i}`));
  };
  visit(root, '#');
  return { patterns, propertyEntries, conditions };
}

export function compile(root) {
  const resolve = resolver(root);
  const { patterns, propertyEntries, conditions } = audit(root, resolve, conditionType);
  const typeSchema = root.properties?.type;
  // Barkpark publishes a finite inline schema. Reuse its top-level rule for
  // child arrays so every field-ref reaches checkBlock once, at any depth.
  const inline = root.definitions?.inline;
  const inlineChildren = new Set();
  if (inline?.allOf?.some((branch) => branch.if?.properties?.type?.const === 'field-ref' && branch.then?.$ref === '#')) {
    for (const branch of inline.allOf) {
      if (branch.properties?.children?.items) inlineChildren.add(branch.properties.children);
    }
  }
  const deref = (node) => ('$ref' in node ? deref(resolve(node.$ref)) : node);
  function exactKeys(value, keys) {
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
  }
  function conditionType(condition) {
    if (!exactKeys(condition, ['properties', 'required']) || !Array.isArray(condition.required)
      || condition.required.length !== 1 || condition.required[0] !== 'type') return undefined;
    if (!exactKeys(condition.properties, ['type']) || !exactKeys(condition.properties.type, ['const'])) return undefined;
    return typeof condition.properties.type.const === 'string' ? condition.properties.type.const : undefined;
  }
  const typeDispatch = Array.isArray(root.allOf)
    ? root.allOf.reduce((dispatch, branch) => {
      if (dispatch === null) return null;
      const type = exactKeys(branch, ['if', 'then']) ? conditionType(branch.if) : undefined;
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
    if (typeof target.type === 'string') return TYPES[target.type](value);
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

  const trial = (parent, value, node, path, depth, level) => {
    const out = { errors: capped(), ids: [], stopped: [], visiting: parent.visiting };
    check(value, node, path, out, depth, level);
    return out;
  };

  // One at a time: a spread of 200,000 entries overflows the call stack.
  const merge = (out, from) => {
    for (const e of from.errors) out.errors.push(e);
    out.errors.more += from.errors.more;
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

  function check(value, node, path, out, depth, level) {
    const type = containerType(value);
    // Recursive schemas can descend without visiting another block. Leave the
    // first container past the JSON limit to scanDepth, which reports it once.
    if (level > MAX_VALUE_DEPTH && (type === 'object' || type === 'array')) return;
    if (type === 'object' && isPortableText(value)) return out.errors.push(error('portable_text_block', path, 'a Sanity Portable Text block (_type "block"), not a PortableDoc block'));
    const target = deref(node);
    if (target === root && depth === MAX_DEPTH) {
      if (value === UNREADABLE || type !== undefined) out.stopped.push(path);
      return out.errors.push(error('too_deep', path, `blocks nest deeper than ${MAX_DEPTH}`));
    }
    if (value === UNREADABLE || type === UNREADABLE) return refuseUnreadable(out, path, target === root);
    // Combinators can check the same container at the same level. Only a
    // descent back to an active ancestor is a cycle. Siblings may share it.
    const at = type === undefined ? undefined : out.visiting.get(value);
    if (at !== undefined && at < level) {
      out.stopped.push(path);
      return out.errors.push(error('too_deep', path, 'value contains a cycle'));
    }
    const entering = type !== undefined && at === undefined;
    if (entering) out.visiting.set(value, level);
    if (target === root) checkBlock(value, path, out, depth, level);
    else checkNode(value, target, path, out, depth, level);
    if (entering) {
      if (out.pendingInline) out.pendingInline.leave.push(value);
      else out.visiting.delete(value);
    }
  }

  function refuseUnreadable(out, path, block) {
    out.stopped.push(path);
    out.errors.push(unreadableError(path, block));
  }

  function unreadableError(path, block) {
    return error(block ? 'block_not_object' : 'wrong_field_type', path,
      block ? 'a block must be a plain data object' : 'expected JSON data in a plain object or array, without accessors');
  }

  function checkBlock(value, path, out, depth, level) {
    if (!isObject(value)) return out.errors.push(error('block_not_object', path, `a block must be an object, got ${show(value)}`));
    const id = dataValue(ownProperty(value, 'id'));
    if (typeof id === 'string' && id !== '') out.ids.push({ id, path: pointer(path, 'id') });
    checkNode(value, root, path, out, depth + 1, level);
  }

  function checkNode(value, node, path, out, depth, level) {
    if (node.type && !accepts(node, value)) {
      return out.errors.push(error('wrong_field_type', path, `expected ${[].concat(node.type).join(' or ')}, got ${show(value)}`));
    }
    if ('const' in node && value !== node.const) out.errors.push(error('value_not_allowed', path, `expected ${show(node.const)}, got ${show(value)}`));
    if (node.enum && !node.enum.includes(value)) {
      out.errors.push(node === typeSchema
        ? error('unknown_block_type', path, `${show(value)} is not a PortableDoc block type`)
        : error('value_not_allowed', path, `${show(value)} is not one of ${node.enum.map(show).join(', ')}`));
    }
    if (typeof value === 'string' && 'pattern' in node && !patterns.get(node).test(value)) {
      out.errors.push(error('value_not_allowed', path, `${show(value)} does not match pattern ${show(node.pattern)}`));
    }
    if (typeof value === 'number' && 'minimum' in node && value < node.minimum) out.errors.push(error('value_not_allowed', path, `${value} is below ${node.minimum}`));
    if (typeof value === 'number' && 'maximum' in node && value > node.maximum) out.errors.push(error('value_not_allowed', path, `${value} is above ${node.maximum}`));
    if (isObject(value)) {
      for (const key of node.required ?? []) {
        if (ownProperty(value, key) === undefined) out.errors.push(error('missing_required_field', pointer(path, key), `${key} is required`));
      }
      const properties = node.properties;
      for (const [key, child] of propertyEntries.get(node) ?? Object.entries(properties ?? {})) {
        const property = ownProperty(value, key);
        if (property !== undefined) check(dataValue(property), child, pointer(path, key), out, depth, level + 1);
      }
      const additional = node.additionalProperties;
      if (additional !== undefined && additional !== true) {
        const keys = containerKeys(value, false);
        if (keys === UNREADABLE) return refuseUnreadable(out, path, false);
        for (const key of keys) {
          if (properties && Object.hasOwn(properties, key)) continue;
          const at = pointer(path, key);
          if (additional === false) out.errors.push(error('value_not_allowed', at, `property ${show(key)} is not allowed`));
          else check(dataValue(ownProperty(value, key)), additional, at, out, depth, level + 1);
        }
      }
    }
    if (Array.isArray(value) && node.items) {
      if (inlineChildren.has(node)) {
        out.pendingInline = itemFrame(value, inline, path, depth, level);
      } else checkItems(value, node.items, path, out, depth, level);
    }
    let allOf = node.allOf ?? [];
    if (node === root && typeDispatch) {
      const type = isObject(value) ? dataValue(ownProperty(value, 'type')) : undefined;
      allOf = typeDispatch.get(type) ?? [];
    }
    for (const child of allOf) check(value, child, path, out, depth, level);
    if (node.if && node.then) {
      // A failed type trial on every ordinary span would build and discard an error.
      const expected = conditions.get(node);
      const type = expected !== undefined && isObject(value) ? dataValue(ownProperty(value, 'type')) : undefined;
      const matches = typeof type === 'string' ? type === expected : trial(out, value, node.if, path, depth, level).errors.length === 0;
      if (matches) check(value, node.then, path, out, depth, level);
    }
    if (node.anyOf) checkAnyOf(value, node.anyOf, path, out, depth, level);
    if (node.not && trial(out, value, node.not, path, depth, level).errors.length === 0) out.errors.push(error('value_not_allowed', path, `matches a shape the schema forbids here, got ${show(value)}`));
  }

  function itemFrame(value, node, path, depth, level) {
    const length = arrayLength(value);
    const keys = containerKeys(value, true, length);
    return { value, node, path, depth, level, length, keys, index: 0, next: 0, leave: [] };
  }

  function checkHoles(frame, end, out) {
    if (frame.next === end) return;
    const { node, path, depth, level } = frame;
    const missing = frame.missing ??= trial(out, undefined, node, '', depth, level + 1).errors;
    if (!missing.length) return;
    // A gap can have billions of holes. Count errors after the list is full.
    for (; frame.next < end && out.errors.length < MAX_ERRORS; frame.next++) {
      const at = pointer(path, frame.next);
      for (const e of missing) out.errors.push({ ...e, path: at + e.path });
      out.errors.more += missing.more;
    }
    out.errors.more += (end - frame.next) * (missing.length + missing.more);
  }

  function checkItems(value, node, path, out, depth, level) {
    // Suspend siblings while checking inline children. Keep their ancestors
    // active for cycle checks without using the JS stack for each mark.
    const stack = [itemFrame(value, node, path, depth, level)];
    while (stack.length) {
      const frame = stack.at(-1);
      if (frame.keys === UNREADABLE || frame.index === frame.keys.length) {
        if (frame.keys === UNREADABLE) refuseUnreadable(out, frame.path, false);
        else checkHoles(frame, frame.length, out);
        for (const ancestor of frame.leave) out.visiting.delete(ancestor);
        stack.pop();
        continue;
      }
      const key = frame.keys[frame.index++];
      checkHoles(frame, Number(key), out);
      frame.next = Number(key) + 1;
      check(dataValue(ownProperty(frame.value, key, false)), frame.node, pointer(frame.path, key), out, frame.depth, frame.level + 1);
      if (out.pendingInline) {
        stack.push(out.pendingInline);
        out.pendingInline = undefined;
      }
    }
  }

  function checkAnyOf(value, branches, path, out, depth, level) {
    const trials = branches.map((branch) => ({ branch, result: trial(out, value, branch, path, depth, level) }));
    const pass = trials.find((t) => t.result.errors.length === 0);
    if (pass) return merge(out, pass.result);
    const fit = trials.find((t) => accepts(t.branch, value));
    if (!fit) return out.errors.push(error('wrong_field_type', path, `no allowed shape takes ${show(value)}; expected ${shapeTypes(branches).join(' or ')}`));
    merge(out, fit.result);
  }

  return function validate(doc) {
    const type = containerType(doc);
    if (type !== 'object' && type !== 'array') return { ok: false, errors: [error('not_a_doc', '', `a doc is an object with a blocks array, or a blocks array, got ${doc === undefined ? 'none' : show(doc)}`)] };
    const base = type === 'array' ? '' : '/blocks';
    const property = type === 'object' ? ownProperty(doc, 'blocks') : undefined;
    const blocks = type === 'array' ? doc : dataValue(property);
    if (containerType(blocks) !== 'array') return { ok: false, errors: [error('not_a_doc', base, `blocks must be an array, got ${property === undefined ? 'none' : show(blocks)}`)] };
    const out = { errors: capped(), ids: [], stopped: [], visiting: new Map() };
    const blocksLevel = type === 'array' ? 1 : 2;
    if (type === 'object') out.visiting.set(doc, 1);
    out.visiting.set(blocks, blocksLevel);
    checkItems(blocks, root, base, out, 0, blocksLevel);
    scanDepth(doc, { onTooDeep: (path) => out.errors.push(error('too_deep', path, TOO_DEEP_VALUE)) },
      (path) => out.errors.push(unreadableError(path, false)), new Set(out.stopped));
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
