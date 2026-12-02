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

// The array a block's JSON pointer sits in, with the pointer to it and the block's index; null for none.
function placeOf(doc, path) {
  const m = /^(.*)\/(0|[1-9][0-9]*)$/.exec(typeof path === 'string' ? path : '');
  if (!m) return null;
  const keys = m[1] === '' ? [] : m[1].slice(1).split('/').map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'));
  const list = keys.reduce((n, k) => (isMap(n) || Array.isArray(n) ? n[k] : undefined), doc);
  const index = Number(m[2]);
  return Array.isArray(list) && index in list ? { list, at: m[1], index } : null;
}
const headingAt = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);

/**
 * The sections a heading's section may trade places with: each heading in the same blocks array, of
 * the same level, under the same parent heading (the nearest higher one before it), with where its
 * section starts and ends, as packages/text/section.js cuts one. null when `path` is no heading.
 */
export function siblingsOf(doc, path) {
  const place = placeOf(doc, path);
  if (!place || !headingAt(place.list[place.index])) return null;
  const { list, index } = place;
  const level = levelOf(list[index]);
  const higher = (i) => headingAt(list[i]) && levelOf(list[i]) < level;
  const lo = list.findLastIndex((b, i) => i < index && higher(i)) + 1;
  const after = list.findIndex((b, i) => i > index && higher(i));
  const hi = after === -1 ? list.length : after;
  const out = [];
  for (let i = lo; i < hi; i++) {
    if (!headingAt(list[i]) || levelOf(list[i]) !== level) continue;
    // Up to the next heading of the same or a higher level: one at `hi` is higher, so the section stops there.
    const end = list.findIndex((b, n) => n > i && headingAt(b) && levelOf(b) <= level);
    out.push({ path: `${place.at}/${i}`, from: i, to: end === -1 ? hi : end });
  }
  return out;
}

/**
 * The heading at `path` and its blocks moved into the place of a sibling section: `to` is that
 * sibling's heading path, or 'up' / 'down' for the one next to it. Moving up puts the section before
 * the sibling, moving down after the sibling's section. { doc, path } with the heading's new path,
 * or { error } in plain words; `doc` is left as it was.
 */
export function moveSection(doc, path, to) {
  const siblings = siblingsOf(doc, path);
  if (!siblings) return { error: 'that is not a heading in this doc' };
  const k = siblings.findIndex((s) => s.path === path);
  const j = to === 'up' ? k - 1 : to === 'down' ? k + 1 : siblings.findIndex((s) => s.path === to);
  if (!siblings[j] || j === k) {
    if (to === 'up' || to === 'down') return { error: `no heading of the same level to move ${to === 'up' ? 'above' : 'below'} under the same parent` };
    return { error: 'a section moves only among headings of its own level under the same parent' };
  }
  const next = structuredClone(doc);
  const place = placeOf(next, path);
  const list = place.list;
  const s = siblings[k];
  const t = siblings[j];
  const moved = list.slice(s.from, s.to);
  const blocks =
    j < k
      ? [...list.slice(0, t.from), ...moved, ...list.slice(t.from, s.from), ...list.slice(s.to)]
      : [...list.slice(0, s.from), ...list.slice(s.to, t.to), ...moved, ...list.slice(t.to)];
  blocks.forEach((b, i) => {
    list[i] = b;
  });
  const at = j < k ? t.from : s.from + (t.to - s.to);
  return { doc: next, path: `${place.at}/${at}` };
}
