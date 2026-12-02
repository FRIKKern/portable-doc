// The playground's Outline: a doc's headings, nested ones too, each with the JSON pointer of its
// block, so a click selects it in the editor. Walks blocks where the schema says they sit, as
// `portable-doc outline` does (that command reads files, so it cannot go in the browser bundle).
import { toPlainText } from '@portable-doc/text';
import { MAX_DEPTH as DEEPEST, blockSchema } from '@portable-doc/validate';
import { blocksOf, parseJson, rangeOfPointer } from './parse.js';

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

// The array a block pointer sits in and its index there, or null.
function placeOf(doc, path) {
  const steps = typeof path === 'string' && path.startsWith('/') ? path.slice(1).split('/').map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~')) : null;
  if (!steps || !/^(0|[1-9][0-9]*)$/.test(steps.at(-1))) return null;
  const list = steps.slice(0, -1).reduce((n, k) => (isMap(n) || Array.isArray(n) ? n[k] : undefined), doc);
  const index = Number(steps.at(-1));
  return Array.isArray(list) && index < list.length ? { list, index, parent: path.slice(0, path.lastIndexOf('/')) } : null;
}

const headingAt = (list, i) => isMap(list[i]) && typeof list[i].type === 'string' && isHeading(list[i]);
// Where the section of the heading at `i` ends: the next heading of the same or a higher level.
function sectionEnd(list, i) {
  const level = levelOf(list[i]);
  const end = list.findIndex((b, j) => j > i && headingAt(list, j) && levelOf(b) <= level);
  return end === -1 ? list.length : end;
}

/**
 * The heading at `path` moved with its section (it and each block under it up to the next heading of
 * the same or a higher level, as packages/text/section.js cuts it) among the same-level sections of
 * its own list, so nesting stays valid. `to` is 'up', 'down' or the path of a sibling heading whose
 * place it takes. { order, from, to, path } (`order` the list's new order as old indexes, `path` the
 * heading's new pointer), else { error } in plain words.
 */
export function sectionMove(doc, path, to) {
  const at = placeOf(doc, path);
  if (!at || !headingAt(at.list, at.index)) return { error: 'that is not a heading in this doc' };
  const { list, index } = at;
  const level = levelOf(list[index]);
  // The same-level headings in this list with no higher-level heading between them and this one.
  const siblings = [];
  for (const dir of [-1, 1])
    for (let j = index + dir; j >= 0 && j < list.length; j += dir) {
      if (!headingAt(list, j)) continue;
      if (levelOf(list[j]) < level) break;
      if (levelOf(list[j]) === level) siblings.push(j);
    }
  siblings.sort((a, b) => a - b);
  const mine = siblings.findIndex((j) => j > index);
  const before = mine === -1 ? siblings.at(-1) : siblings[mine - 1];
  let target;
  if (to === 'up') target = before;
  else if (to === 'down') target = mine === -1 ? undefined : siblings[mine];
  else {
    const there = placeOf(doc, to);
    target = there && there.list === list && siblings.includes(there.index) ? there.index : undefined;
    if (target === undefined) return { error: 'a section moves only among the same-level headings of its own section' };
  }
  if (target === undefined) return { error: `it is already the ${to === 'up' ? 'first' : 'last'} section at its level here` };
  const end = sectionEnd(list, index);
  const rest = list.map((_, i) => i).filter((i) => i < index || i >= end);
  const moved = Array.from({ length: end - index }, (_, k) => index + k);
  const place = target < index ? rest.indexOf(target) : rest.indexOf(sectionEnd(list, target) - 1) + 1;
  rest.splice(place, 0, ...moved);
  return { order: rest, from: Math.min(index, target), to: Math.max(end, sectionEnd(list, target)), path: `${at.parent}/${place}` };
}

/** `doc` with the section moved as sectionMove moves it: { doc, path }, else { error }. */
export function moveSection(doc, path, to) {
  const move = sectionMove(doc, path, to);
  if (move.error) return move;
  const next = structuredClone(doc);
  const { list } = placeOf(next, path);
  const old = [...list];
  move.order.forEach((i, k) => (list[k] = old[i]));
  return { doc: next, path: move.path };
}

/**
 * The same move on the editor's JSON text: only the moved blocks' text changes places, the layout
 * between them stays as typed. { start, end, replacement, path } to put in, else { error }.
 */
export function moveSectionIn(text, path, to) {
  const parsed = parseJson(text);
  if (!parsed.ok) return { error: 'the JSON in the editor does not parse' };
  const move = sectionMove(parsed.value, path, to);
  if (move.error) return move;
  const parent = path.slice(0, path.lastIndexOf('/'));
  const ranges = move.order.map((_, i) => rangeOfPointer(text, `${parent}/${i}`));
  if (ranges.some((r) => !r)) return { error: 'the blocks could not be found in the JSON text' };
  let replacement = '';
  for (let k = move.from; k < move.to; k++) {
    const r = ranges[move.order[k]];
    replacement += text.slice(r.start, r.end) + (k < move.to - 1 ? text.slice(ranges[k].end, ranges[k + 1].start) : '');
  }
  return { start: ranges[move.from].start, end: ranges[move.to - 1].end, replacement, path: move.path };
}
