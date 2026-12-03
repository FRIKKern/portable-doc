// The playground's Outline: a doc's headings, nested ones too, each with the JSON pointer of its
// block, so a click selects it in the editor. Walks blocks where the schema says they sit, as
// `portable-doc outline` does (that command reads files, so it cannot go in the browser bundle).
import { toPlainText } from '@portable-doc/text';
import { MAX_DEPTH as DEEPEST, blockSchema } from '@portable-doc/validate';
import { blocksOf } from './parse.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const resolve = (ref) => ref.slice(1).split('/').filter(Boolean).reduce((n, k) => (isMap(n) ? n[k] : undefined), blockSchema);
// Each block type's schema, aliases included.
const DEFINITIONS = new Map();
for (const rule of blockSchema.allOf ?? []) {
  const type = rule?.if?.properties?.type?.const;
  if (typeof type === 'string' && typeof rule?.then?.$ref === 'string') DEFINITIONS.set(type, resolve(rule.then.$ref));
}
const BLOCK = Symbol('block');

// The schema nodes `nodes` stand for, refs and anyOf/oneOf/allOf opened; BLOCK where a ref is a block.
function open(nodes) {
  const out = [];
  const stack = [...nodes];
  while (stack.length) {
    const n = stack.pop();
    if (!isMap(n)) continue;
    if (n.$ref === '#') out.push(BLOCK);
    else if (typeof n.$ref === 'string') {
      if (n.$ref !== '#/definitions/inline') stack.push(resolve(n.$ref));
    } else {
      out.push(n);
      for (const k of ['anyOf', 'oneOf', 'allOf']) if (Array.isArray(n[k])) for (const c of n[k]) stack.push(c);
    }
  }
  return out;
}

const step = (nodes, key) =>
  open(
    nodes.flatMap((n) => {
      if (n === BLOCK) return [];
      if (typeof key === 'number') return isMap(n.items) ? [n.items] : [];
      if (isMap(n.properties) && Object.hasOwn(n.properties, key)) return [n.properties[key]];
      return isMap(n.additionalProperties) ? [n.additionalProperties] : [];
    }),
  );

// One JSON Pointer step: ~ and / escaped.
const at = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');
const isHeading = (b) => b.type === 'heading' || /^h[1-6]$/.test(b.type);
// h1–h6 by name, else a whole number or digit string 1 to 6, else 2, as the text renderer reads it.
function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type);
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

// Each heading's section number, counted from the top level present: 1, 1.1, 1.2, 2; a skipped level
// counts 0. The same count as `portable-doc outline --numbered`, whose numbers() reads files through
// its imports; scripts/playground-outline-numbers.test.mjs holds the two equal.
function numbered(headings) {
  const top = headings.reduce((min, h) => Math.min(min, h.level), Infinity);
  const counts = [];
  for (const h of headings) {
    const at = h.level - top;
    for (let i = 0; i < at; i++) counts[i] ??= 0;
    counts.length = at + 1;
    counts[at] = (counts[at] ?? 0) + 1;
    h.number = counts.join('.');
  }
  return headings;
}

/** Every heading in `doc` (a blocks array or { blocks }), in document order: [{ level, text, path, id, number }]. */
export function headingsOf(doc) {
  const out = [];
  const block = (b, path, depth) => {
    if (!isMap(b) || typeof b.type !== 'string' || depth >= DEEPEST) return;
    if (isHeading(b)) out.push({ level: levelOf(b), text: toPlainText([b]).trim(), path, id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
    const def = DEFINITIONS.get(b.type);
    if (def) for (const [k, v] of Object.entries(b)) value(v, step(open([def]), k), `${path}/${at(k)}`, depth);
  };
  const value = (v, nodes, path, depth) => {
    if (!nodes.length) return;
    if (nodes.includes(BLOCK)) return block(v, path, depth + 1);
    if (Array.isArray(v)) v.forEach((x, i) => value(x, step(nodes, i), `${path}/${i}`, depth));
    else if (isMap(v)) for (const [k, x] of Object.entries(v)) value(x, step(nodes, k), `${path}/${at(k)}`, depth);
  };
  // A bare blocks array has its blocks at /0, a doc object at /blocks/0.
  const root = Array.isArray(doc) ? '' : '/blocks';
  blocksOf(doc).forEach((b, i) => block(b, `${root}/${i}`, 0));
  return numbered(out);
}

// ---- moving a section ----

const isHeadingBlock = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);
const parentOf = (path) => path.slice(0, path.lastIndexOf('/'));
const indexOf = (path) => Number(path.slice(path.lastIndexOf('/') + 1));
// The value at a JSON pointer, ~1 and ~0 read back.
const valueAt = (doc, pointer) =>
  pointer
    .split('/')
    .slice(1)
    .map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'))
    .reduce((n, k) => (Array.isArray(n) || isMap(n) ? (Object.hasOwn(n, k) ? n[k] : undefined) : undefined), doc);
// Where the section headed at list[i] ends: the next heading of the same or a higher level, else the list's end.
function sectionEnd(list, i) {
  const level = levelOf(list[i]);
  const end = list.findIndex((b, j) => j > i && isHeadingBlock(b) && levelOf(b) <= level);
  return end === -1 ? list.length : end;
}

/**
 * Moves the section headed at `path` (the heading and each block after it up to the next heading of the same or a
 * higher level, as packages/text/section.js cuts it) to where the sibling section headed at `to` stands: before it
 * when `to` comes first, after it when `to` comes later. Siblings sit in the same blocks array (a tab's or a
 * callout's body moves only within that body), at the same level, with no higher heading between them, so the
 * nesting stays as it was. { doc, path, blocks } with a new doc, the heading's new path and the blocks moved, or { error }.
 */
export function moveSection(doc, path, to) {
  const listed = new Set(headingsOf(doc).map((h) => h.path));
  if (!listed.has(path) || !listed.has(to)) return { error: 'that is not a heading in this doc' };
  if (path === to) return { error: 'the section is already there' };
  if (parentOf(path) !== parentOf(to)) return { error: 'a section moves only among the blocks it sits in' };
  const next = structuredClone(doc);
  const list = valueAt(next, parentOf(path));
  const from = indexOf(path);
  const at = indexOf(to);
  const level = levelOf(list[from]);
  if (levelOf(list[at]) !== level) return { error: `an h${level} section moves only among h${level} sections` };
  const [lo, hi] = from < at ? [from, at] : [at, from];
  if (list.slice(lo + 1, hi).some((b) => isHeadingBlock(b) && levelOf(b) < level)) return { error: 'a section moves only within the section above it' };
  const end = sectionEnd(list, from);
  const moved = list.slice(from, end);
  const where = at < from ? at : sectionEnd(list, at) - moved.length;
  // No spread into a call: a long doc's blocks would overflow the stack.
  const rest = list.slice(0, from).concat(list.slice(end));
  const arranged = rest.slice(0, where).concat(moved, rest.slice(where));
  list.length = 0;
  for (const block of arranged) list.push(block);
  return { doc: next, path: `${parentOf(path)}/${where}`, blocks: moved.length };
}

/** The section headed at `path` moved one sibling up (step -1) or down (step 1), as moveSection moves it. */
export function stepSection(doc, path, step) {
  if (!new Set(headingsOf(doc).map((h) => h.path)).has(path)) return { error: 'that is not a heading in this doc' };
  const list = valueAt(doc, parentOf(path));
  const from = indexOf(path);
  const level = levelOf(list[from]);
  let at = -1;
  if (step < 0) {
    for (let i = from - 1; i >= 0; i--) if (isHeadingBlock(list[i]) && levelOf(list[i]) <= level) { at = i; break; }
  } else at = sectionEnd(list, from);
  if (!isHeadingBlock(list[at]) || levelOf(list[at]) !== level) return { error: `it is already the ${step < 0 ? 'first' : 'last'} section at its level` };
  return moveSection(doc, path, `${parentOf(path)}/${at}`);
}
