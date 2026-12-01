import { blockSchema } from '@portable-doc/validate';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const pointer = (path, key) => `${path}/${String(key).replaceAll('~', '~0').replaceAll('/', '~1')}`;
const resolve = (ref) => ref.slice(1).split('/').filter(Boolean).reduce((node, key) => node[key.replaceAll('~1', '/').replaceAll('~0', '~')], blockSchema);
const deref = (node) => ('$ref' in node ? deref(resolve(node.$ref)) : node);

const TYPES = {
  object: isMap,
  array: Array.isArray,
  string: (v) => typeof v === 'string',
  number: (v) => typeof v === 'number',
  integer: Number.isInteger,
  boolean: (v) => typeof v === 'boolean',
  null: (v) => v === null,
};

// The anyOf branch whose ids validate counts in a valid doc: the first that takes the value.
// A block needs its type; a branch with not: { required } refuses an object that has those keys.
function takes(branch, value) {
  const node = deref(branch);
  if (node === blockSchema) return isMap(value) && Object.hasOwn(value, 'type');
  if (node.type && ![].concat(node.type).some((t) => TYPES[t](value))) return false;
  if (node.not?.required && isMap(value) && node.not.required.every((k) => Object.hasOwn(value, k))) return false;
  return true;
}

// Every block id validate counts, in its order: blocks reached through the schema, slots and list item children too.
function walk(value, branch, path, found) {
  const node = deref(branch);
  if (node === blockSchema) {
    if (!isMap(value)) return;
    if (typeof value.id === 'string' && value.id !== '') found.push({ block: value, path: pointer(path, 'id') });
  }
  if (isMap(value)) for (const [key, child] of Object.entries(node.properties ?? {})) if (Object.hasOwn(value, key)) walk(value[key], child, pointer(path, key), found);
  if (Array.isArray(value) && node.items) value.forEach((item, i) => walk(item, node.items, pointer(path, i), found));
  for (const child of node.allOf ?? []) {
    const type = child.if?.properties?.type?.const;
    if (type === undefined ? !child.if : isMap(value) && value.type === type) walk(value, child.then ?? child, path, found);
  }
  const fit = node.anyOf?.find((b) => takes(b, value));
  if (fit) walk(value, fit, path, found);
}

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

// Joins docs in order: the first doc's other keys (title, meta) kept, and each id after its first use renamed id-2, id-3, ... to one no block holds.
export function concatDocs(docs) {
  const { blocks: _, ...head } = Array.isArray(docs[0]) ? {} : docs[0];
  const doc = { ...structuredClone(head), blocks: docs.flatMap((d) => structuredClone(blocksOf(d))) };
  const found = [];
  doc.blocks.forEach((block, i) => walk(block, { $ref: '#' }, pointer('/blocks', i), found));
  const used = new Set(found.map((f) => f.block.id));
  const seen = new Set();
  const renamed = [];
  for (const { block, path } of found) {
    const from = block.id;
    if (!seen.has(from)) {
      seen.add(from);
      continue;
    }
    let n = 2;
    while (used.has(`${from}-${n}`)) n++;
    const to = `${from}-${n}`;
    used.add(to);
    seen.add(to);
    block.id = to;
    renamed.push({ from, to, path });
  }
  return { doc, renamed };
}
