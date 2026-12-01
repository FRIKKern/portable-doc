import { MAX_DEPTH, blockSchema as root } from '@portable-doc/validate';

// Join docs into one and rename each block id that would repeat, so the result passes validate.
// The ids counted are the ones validate counts: each top-level block and each block the schema
// reaches through "$ref": "#" (slots, section, tab and step blocks, list item children, a
// figure's child), walked as validate walks a doc that validates. An anyOf takes its first branch
// whose type, const, enum, required keys and not fit the value, else the first whose type does.

export const MIN_DOCS = 2;
export const MAX_DOCS = 20;

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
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
const resolve = (ref) => ref.slice(1).split('/').filter(Boolean).reduce((node, key) => node[unescape(key)], root);
const deref = (node) => ('$ref' in node ? deref(resolve(node.$ref)) : node);
const kindOf = (v) => (v === null ? 'null' : typeof v);
const isPortableText = (v) => v._type === 'block' && ['children', 'markDefs', 'listItem'].some((key) => Object.hasOwn(v, key));

// The type each top-level allOf branch dispatches on, as validate's typeDispatch reads it.
const thenOf = new Map();
for (const branch of root.allOf ?? []) {
  const type = branch.if?.properties?.type?.const;
  if (typeof type === 'string') thenOf.set(type, [...(thenOf.get(type) ?? []), branch.then]);
}

function accepts(node, value) {
  const target = deref(node);
  if (target.type) return [].concat(target.type).some((t) => TYPES[t](value));
  const options = 'const' in target ? [target.const] : target.enum;
  return !options || options.some((option) => (option === null ? value === null : kindOf(option) === typeof value));
}

function fits(node, value) {
  const target = deref(node);
  if (target.type && !accepts(target, value)) return false;
  if ('const' in target && value !== target.const) return false;
  if (target.enum && !target.enum.includes(value)) return false;
  if (isObject(value)) {
    if ((target.required ?? []).some((key) => !Object.hasOwn(value, key))) return false;
    for (const [key, child] of Object.entries(target.properties ?? {})) if (Object.hasOwn(value, key) && !fits(child, value[key])) return false;
  }
  return !(target.not && fits(target.not, value));
}

function walk(value, node, path, depth, found) {
  if (isObject(value) && isPortableText(value)) return;
  const target = deref(node);
  if (target === root) return block(value, path, depth, found);
  if (target.type && !accepts(target, value)) return;
  if (isObject(value)) for (const [key, child] of Object.entries(target.properties ?? {})) if (Object.hasOwn(value, key)) walk(value[key], child, pointer(path, key), depth, found);
  if (Array.isArray(value) && target.items) value.forEach((item, i) => walk(item, target.items, pointer(path, i), depth, found));
  for (const child of target.allOf ?? []) walk(value, child, path, depth, found);
  if (target.if && target.then && fits(target.if, value)) walk(value, target.then, path, depth, found);
  if (target.anyOf) {
    const branch = target.anyOf.find((b) => fits(b, value)) ?? target.anyOf.find((b) => accepts(b, value));
    if (branch) walk(value, branch, path, depth, found);
  }
}

function block(value, path, depth, found) {
  if (depth === MAX_DEPTH || !isObject(value)) return;
  if (typeof value.id === 'string' && value.id !== '') found.push({ block: value, path });
  for (const [key, child] of Object.entries(root.properties ?? {})) if (Object.hasOwn(value, key)) walk(value[key], child, pointer(path, key), depth + 1, found);
  for (const then of thenOf.get(value.type) ?? []) walk(value, then, path, depth + 1, found);
}

/** docs: 2 to 20 checked docs. Gives { doc, renamed: [{ from, to, path }] }, path the block's JSON pointer in doc. */
export function concatDocs(docs) {
  const blocks = docs.flatMap((doc) => structuredClone(Array.isArray(doc) ? doc : doc.blocks));
  const found = [];
  blocks.forEach((b, i) => walk(b, root, `/blocks/${i}`, 0, found));
  const used = new Set(found.map((f) => f.block.id));
  const seen = new Set();
  const renamed = [];
  for (const { block: b, path } of found) {
    const from = b.id;
    if (!seen.has(from)) {
      seen.add(from);
      continue;
    }
    let n = 2;
    while (used.has(`${from}-${n}`)) n++;
    const to = `${from}-${n}`;
    used.add(to);
    b.id = to;
    renamed.push({ from, to, path });
  }
  const first = Array.isArray(docs[0]) ? {} : docs[0];
  const head = Object.fromEntries(['title', 'meta'].filter((key) => Object.hasOwn(first, key)).map((key) => [key, structuredClone(first[key])]));
  return { doc: { ...head, blocks }, renamed };
}
