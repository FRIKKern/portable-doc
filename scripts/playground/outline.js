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
const isHeading = (b) => isMap(b) && typeof b.type === 'string' && (b.type === 'heading' || /^h[1-6]$/.test(b.type));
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

// A heading's sibling sections: the headings of its level between the nearest higher-level heading
// before it and the next after it, each with the blocks under it up to the next heading of the same
// or a higher level, as the section tool cuts them (packages/text/section.js). [{ start, end }].
function siblingsOf(blocks, index) {
  const level = levelOf(blocks[index]);
  const higher = (b) => isHeading(b) && levelOf(b) < level;
  let lo = index;
  while (lo > 0 && !higher(blocks[lo - 1])) lo -= 1;
  let hi = index + 1;
  while (hi < blocks.length && !higher(blocks[hi])) hi += 1;
  const starts = [];
  for (let i = lo; i < hi; i++) if (isHeading(blocks[i]) && levelOf(blocks[i]) === level) starts.push(i);
  return starts.map((start, k) => ({ start, end: starts[k + 1] ?? hi }));
}

const unescape = (token) => token.replace(/~1/g, '/').replace(/~0/g, '~');
const splitPath = (path) => {
  const cut = path.lastIndexOf('/');
  const last = path.slice(cut + 1);
  return { parent: path.slice(0, cut), index: /^(0|[1-9][0-9]*)$/.test(last) ? Number(last) : -1 };
};
const valueAt = (doc, pointer) =>
  pointer
    .split('/')
    .slice(1)
    .reduce((v, token) => (Array.isArray(v) || isMap(v) ? v[unescape(token)] : undefined), doc);

/**
 * The outline's move: the heading at JSON pointer `path` in the JSON `text`, and every block under it
 * up to the next heading of the same or a higher level, moved among the sections of its level under
 * the same heading in the same blocks list (a tab's or callout's body stays its own). `to` is 'up',
 * 'down', or the path of a sibling heading it is dropped on, whose place it takes. Only the moved
 * blocks' text changes, so the rest keeps its layout. { json, start, end, replacement, path, blocks,
 * heading }: the new JSON, the span of `text` it replaces and with what, the heading's new path, the
 * section's block count and the heading's text; or { error } when it cannot move there.
 */
export function moveSection(text, path, to) {
  const parsed = parseJson(text);
  if (!parsed.ok) return { error: 'the JSON in the editor does not parse' };
  const { parent, index } = splitPath(String(path));
  const blocks = valueAt(parsed.value, parent);
  if (!Array.isArray(blocks) || !isHeading(blocks[index])) return { error: 'there is no heading at that place any more' };
  const sections = siblingsOf(blocks, index);
  const k = sections.findIndex((s) => s.start === index);
  let m = to === 'up' ? k - 1 : to === 'down' ? k + 1 : -1;
  if (to !== 'up' && to !== 'down') {
    const target = splitPath(String(to));
    if (target.parent === parent) m = sections.findIndex((s) => s.start === target.index);
    if (m === -1) return { error: 'a section moves only among the headings of its level under the same heading' };
  }
  if (m < 0) return { error: 'it is already the first section of its level under its heading' };
  if (m >= sections.length) return { error: 'it is already the last section of its level under its heading' };
  if (m === k) return { error: 'it is already there' };
  const order = sections.slice();
  const [taken] = order.splice(k, 1);
  order.splice(m, 0, taken);
  const first = sections[0].start;
  const last = sections.at(-1).end;
  const ranges = [];
  for (let i = first; i < last; i++) {
    const range = rangeOfPointer(text, `${parent}/${i}`);
    if (!range) return { error: 'the JSON in the editor does not parse' };
    ranges.push(range);
  }
  const moved = order.flatMap((s) => Array.from({ length: s.end - s.start }, (_, i) => s.start + i - first));
  // Each block's text in its new place; the commas and spaces between blocks stay where they were.
  let replacement = '';
  moved.forEach((from, p) => {
    replacement += text.slice(ranges[from].start, ranges[from].end);
    if (p < moved.length - 1) replacement += text.slice(ranges[p].end, ranges[p + 1].start);
  });
  const start = ranges[0].start;
  const end = ranges.at(-1).end;
  const before = order.slice(0, m).reduce((n, s) => n + s.end - s.start, 0);
  const section = sections[k];
  return {
    json: text.slice(0, start) + replacement + text.slice(end),
    start,
    end,
    replacement,
    path: `${parent}/${first + before}`,
    blocks: section.end - section.start,
    heading: toPlainText([blocks[index]]).trim(),
  };
}
