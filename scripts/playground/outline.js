// The playground's Outline: a doc's headings, nested ones too, each with the JSON pointer of its
// block, so a click selects it in the editor. Walks blocks where the schema says they sit, as
// `portable-doc outline` does (that command reads files, so it cannot go in the browser bundle).
import { toPlainText } from '@portable-doc/text';
import { MAX_DEPTH as DEEPEST, blockSchema } from '@portable-doc/validate';
import { regradeSection } from '../../packages/cli/regrade-section.js';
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

// Moving a section: a heading and each block after it up to the next heading of the same or a
// higher level, as the section tool cuts them (packages/text/section.js), moved only past sections
// of the same level in the same list and under the same parent heading, so nesting stays as it was.
const unescape = (k) => k.replace(/~1/g, '/').replace(/~0/g, '~');
export const valueAt = (doc, path) => path.split('/').slice(1).map(unescape).reduce((n, k) => (isMap(n) || Array.isArray(n) ? n[k] : undefined), doc);
const headingAt = (blocks, i) => isMap(blocks[i]) && typeof blocks[i].type === 'string' && isHeading(blocks[i]);
const endOf = (blocks, i) => {
  const level = levelOf(blocks[i]);
  const to = blocks.findIndex((b, j) => j > i && headingAt(blocks, j) && levelOf(b) <= level);
  return to === -1 ? blocks.length : to;
};

/**
 * Where the section of the heading at `path` goes when moved `where`: 'up', 'down', or onto the
 * heading at another path (before it moving up, after its section moving down). { list, from, to,
 * count, order } with `list` the pointer of the blocks array, `order` the old indexes in their new
 * order and `to` the heading's new index; { error } when the move would leave its siblings.
 */
export function sectionMove(doc, path, where) {
  const cut = /^(.*)\/(0|[1-9][0-9]*)$/.exec(typeof path === 'string' ? path : '');
  const blocks = cut ? valueAt(doc, cut[1]) : undefined;
  const from = cut ? Number(cut[2]) : -1;
  if (!Array.isArray(blocks) || !headingAt(blocks, from)) return { error: 'no heading sits there in a list of blocks' };
  const level = levelOf(blocks[from]);
  // Siblings: the headings of this level between the parent heading (one of a higher level) and the next one.
  let first = from;
  while (first > 0 && !(headingAt(blocks, first - 1) && levelOf(blocks[first - 1]) < level)) first -= 1;
  const parentEnd = blocks.findIndex((b, i) => i > from && headingAt(blocks, i) && levelOf(b) < level);
  const siblings = [];
  blocks.slice(first, parentEnd === -1 ? undefined : parentEnd).forEach((b, j) => {
    if (headingAt(blocks, first + j) && levelOf(b) === level) siblings.push(first + j);
  });
  const k = siblings.indexOf(from);
  let target;
  if (where === 'up') target = siblings[k - 1];
  else if (where === 'down') target = siblings[k + 1];
  else {
    const there = /^(.*)\/(0|[1-9][0-9]*)$/.exec(typeof where === 'string' ? where : '');
    target = there && there[1] === cut[1] && siblings.includes(Number(there[2])) ? Number(there[2]) : undefined;
    if (target === undefined) return { error: `a heading moves only among the h${level} headings under the same heading` };
  }
  if (target === undefined) return { error: `it is already the ${where === 'up' ? 'first' : 'last'} h${level} section under its heading` };
  const end = endOf(blocks, from);
  const count = end - from;
  const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
  if (target === from) return { list: cut[1], from, to: from, count, order: range(0, blocks.length) };
  const order =
    target < from
      ? [...range(0, target), ...range(from, end), ...range(target, from), ...range(end, blocks.length)]
      : [...range(0, from), ...range(end, endOf(blocks, target)), ...range(from, end), ...range(endOf(blocks, target), blocks.length)];
  return { list: cut[1], from, to: order.indexOf(from), count, order };
}

/**
 * The editor's text with the section of the heading at `path` moved `where` (see sectionMove), each
 * block's own text and the spacing between blocks kept: { start, end, replacement, text, path, count }
 * to put in place of start..end, `path` the heading's new pointer; { error } when it cannot move.
 */
export function moveSection(text, path, where) {
  const parsed = parseJson(text);
  if (!parsed.ok) return { error: 'the JSON does not parse; fix it first' };
  const move = sectionMove(parsed.value, path, where);
  if (move.error) return move;
  const done = reorderText(text, move.list, move.order);
  return done.error ? done : { ...done, path: `${move.list}/${move.to}`, count: move.count };
}

/**
 * The editor's text with the array at pointer `list` put in `order` (its old indexes in their new
 * order), each entry's own text and the spacing between entries kept: { start, end, replacement,
 * text } to put in place of start..end, or { error }. Section moves and the Render preview's item
 * and row moves (reorder.js) both edit through it.
 */
export function reorderText(text, list, order) {
  const changed = order.map((old, i) => old !== i);
  const lo = changed.indexOf(true);
  if (lo === -1) return { error: 'it is already there' };
  const hi = changed.lastIndexOf(true) + 1;
  const ranges = [];
  for (let i = lo; i < hi; i += 1) {
    const r = rangeOfPointer(text, `${list}/${i}`);
    const last = ranges.at(-1);
    if (!r || (last && r.start < last.end)) return { error: 'the blocks could not be found in the text' };
    ranges.push(r);
  }
  const entry = (i) => text.slice(ranges[i - lo].start, ranges[i - lo].end);
  let replacement = '';
  for (let i = lo; i < hi; i += 1) replacement += (i > lo ? text.slice(ranges[i - lo - 1].end, ranges[i - lo].start) : '') + entry(order[i]);
  const start = ranges[0].start;
  const end = ranges[ranges.length - 1].end;
  return { start, end, replacement, text: text.slice(0, start) + replacement + text.slice(end) };
}

// Promote and Demote: a top-level heading and every heading in its section one level up (-1) or down (1),
// through regradeSection (packages/cli/regrade-section.js), which the language server's Promote section shares.
const topIndex = (doc, path) => {
  const cut = /^(.*)\/(0|[1-9][0-9]*)$/.exec(typeof path === 'string' ? path : '');
  const root = Array.isArray(doc) ? '' : isMap(doc) && Array.isArray(doc.blocks) ? '/blocks' : null;
  return cut && root !== null && cut[1] === root ? Number(cut[2]) : null;
};

/** Whether the heading at `path` in `doc` can move `step` levels with its section: every level stays 1 to 6, no new heading jump. */
export function canRegrade(doc, path, step) {
  const at = topIndex(doc, path);
  return at !== null && regradeSection(doc, at, step) !== null;
}

/**
 * The editor's text with the heading at `path` and every heading in its section moved `step` levels:
 * { start, end, replacement, text, count } to put in place of start..end, only each heading's level (or
 * its h1–h6 type) rewritten, ids and the rest of the text kept; { error } when it is not offered.
 */
export function regradeHeading(text, path, step) {
  const parsed = parseJson(text);
  if (!parsed.ok) return { error: 'the JSON does not parse; fix it first' };
  const doc = parsed.value;
  const at = topIndex(doc, path);
  if (at === null) return { error: 'only a top-level heading changes level with its section' };
  const done = regradeSection(doc, at, step);
  if (!done) return { error: 'a level would leave 1 to 6 or open a heading jump' };
  const root = Array.isArray(doc) ? '' : '/blocks';
  const was = blocksOf(doc);
  const now = blocksOf(done.doc);
  const edits = [];
  for (const i of done.indexes) {
    const key = /^h[1-6]$/.test(now[i].type) ? 'type' : 'level';
    // A heading with no level of its own (read as 2) gets the whole block written out.
    const own = Object.hasOwn(was[i], key) ? rangeOfPointer(text, `${root}/${i}/${key}`) : null;
    const whole = own ? null : rangeOfPointer(text, `${root}/${i}`);
    const range = own ?? whole;
    const last = edits.at(-1);
    if (!range || (last && range.start < last.end)) return { error: 'the headings could not be found in the text' };
    edits.push({ ...range, with: JSON.stringify(own ? now[i][key] : now[i]) });
  }
  let replacement = '';
  edits.forEach((e, k) => (replacement += (k > 0 ? text.slice(edits[k - 1].end, e.start) : '') + e.with));
  const start = edits[0].start;
  const end = edits[edits.length - 1].end;
  return { start, end, replacement, text: text.slice(0, start) + replacement + text.slice(end), count: edits.length };
}
