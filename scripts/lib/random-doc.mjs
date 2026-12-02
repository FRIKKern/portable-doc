// SPDX-License-Identifier: Apache-2.0
// Random valid docs for the writers' fuzz test (packages/text/writers-fuzz.test.mjs): one doc per
// seed, the same on every machine. Each block type the schema names starts from its golden, under
// current names, with every text leaf's words swapped for random ones and random marks stacked on
// it. A setting the schema bounds (a boolean, an enum, an integer range) gets a random value; where
// the schema holds blocks, random blocks nest in it. Now and then a doc holds one chain of blocks
// to validate's depth limit. Every doc is checked with validate: one that fails is a bug here.
import { MAX_DEPTH, blockSchema, validate } from '@portable-doc/validate';
import { mulberry32 } from '../../packages/mcp/test/random-ops.mjs';
import { SCHEMA_TYPES } from '../../packages/text/block-forms.mjs';
import { currentNames } from '../../packages/text/current-names.js';
import { READ_ALIASES, goldenBlocks } from '../../packages/text/golden-reads.mjs';

const BLOCKS = blockSchema.definitions.blocks;
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];

// Words no golden holds, so the test can tell the words it gave a doc: Latin with and without
// accents, Greek, Cyrillic, Hebrew, Arabic (one with vowel marks), CJK, and a combining accent.
const BANK = ['Kvorbel', 'Zindrak', 'Plumvex', 'Grüßlich', 'naïvort', 'Ølbjørn', 'Ωμέγαρ', 'Привется', 'שלומית', 'مرحبتي', 'مَرْحَبًا', '漢字語', 'かなもじ', 'Zafe\u0301qon', 'Ǆungla'];
const LONG = [`Lo${'ng'.repeat(64)}`, 'Шир'.repeat(300)];
// Between words: Markdown, HTML, LaTeX and roff specials, emoji, an RTL mark, a zero-width space.
const SEPS = [' ', ' ', ' ', ', ', '. ', ' * ', ' _ ', ' ` ', ' # ', ' > ', ' <i> ', ' & ', ' \\ ', ' [x] ', ' 🙂 ', ' 👩‍💻 ', ' \u200f ', ' \u200b ', ' — ', ' | ', ' $ ', ' % ', ' ~ ', ' { } ', ' - '];
const OURS = new Set([...BANK.flatMap(wordsIn).filter((w) => w.length >= 3), ...LONG]);
const MARKS = [{ type: 'bold' }, { type: 'italic' }, { type: 'strike' }, { type: 'code' }, { type: 'link', href: 'https://example.com/m' }, 'strong', 'em'];
const HREFS = ['https://example.com/a', '/b/c', '#d', 'mailto:e@example.com', 'javascript:void(0)', ''];
const ODD = [0, 1, 2, 7, 1000, 2147483647];
const PROSE = ['paragraph', 'heading', 'list', 'blockquote', 'callout', 'code'];
// Random nesting stops here; only the one chain goes to the depth limit.
const NEST_DEPTH = 5;

let rng = mulberry32(1);
const int = (n) => Math.floor(rng() * n);
const chance = (p) => rng() < p;
const pick = (xs) => xs[int(xs.length)];

/** A run of random words, a space at each end so no word joins a neighbour's; now and then empty or wordless. */
function text() {
  if (chance(0.06)) return '';
  if (chance(0.04)) return pick([' ', '\u00a0', ' 🙂 ']);
  let out = ' ';
  const n = 1 + int(7);
  for (let i = 0; i < n; i++) out += (chance(0.05) ? pick(LONG) : pick(BANK)) + (i < n - 1 ? pick(SEPS) : ' ');
  return out;
}

const marks = (n) => Array.from({ length: n }, () => structuredClone(pick(MARKS)));
const leaf = () => (chance(0.5) ? { type: 'text', value: text(), marks: marks(chance(0.15) ? 6 + int(10) : 1 + int(3)) } : { type: 'text', value: text() });

/** Random inline content: text leaves, mark wrappers and links nested a few deep, code. */
function inline(depth = 0) {
  return Array.from({ length: 1 + int(4) }, () => {
    const r = rng();
    if (depth < 4 && r < 0.15) return { type: pick(['strong', 'em', 'strike']), children: inline(depth + 1) };
    if (depth < 4 && r < 0.25) return { type: 'link', href: pick(HREFS), children: inline(depth + 1) };
    if (r < 0.33) return { type: 'code', value: text() };
    return leaf();
  });
}

const paragraph = () => ({ type: 'paragraph', content: inline() });

/** A copy of `v` with each text leaf's words random, and random marks added to some. */
function swapText(v) {
  if (Array.isArray(v)) return v.map(swapText);
  if (!isMap(v)) return v;
  const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swapText(x)]));
  if (out.type === 'text' && typeof out.value === 'string') {
    out.value = text();
    if (chance(0.4)) out.marks = [...(Array.isArray(out.marks) ? out.marks : []), ...marks(1 + int(3))];
  }
  return out;
}

// Whether a schema node holds blocks somewhere inside it.
const holds = (node) => JSON.stringify(node).includes('"$ref":"#"');
const isAlias = (owner, key) => Object.hasOwn(READ_ALIASES, `${owner}.${key}`);
/** A type's fields that hold blocks, by current name, as [key, schema node]. */
const holders = (type) => Object.entries(BLOCKS[type].properties ?? {}).filter(([key, node]) => holds(node) && !isAlias(type, key));
const CONTAINERS = SCHEMA_TYPES.filter((type) => holders(type).length);

let BASES = null;
/** Each type's golden under current names, or the type alone when it has no golden that validates. */
function base(type) {
  if (!BASES) {
    const goldens = goldenBlocks(new Set(SCHEMA_TYPES));
    BASES = new Map(SCHEMA_TYPES.map((t) => {
      const found = goldens.find((g) => g.file === `${t}.golden.json`) ?? goldens.find((g) => g.block.type === t);
      const block = found ? currentNames(found.block) : { type: t };
      return [t, validate({ blocks: [block] }).ok ? block : { type: t }];
    }));
  }
  return BASES.get(type);
}

/** Values a setting may take: each boolean, each enum value, an integer in its range or an odd one. */
function choices(node) {
  const out = [];
  for (const at of node.anyOf ?? [node]) {
    const types = [].concat(at.type ?? []);
    if (at.enum) out.push(...at.enum);
    else if (types.includes('boolean')) out.push(true, false);
    else if (types.includes('integer')) {
      const lo = at.minimum ?? -Infinity;
      const hi = at.maximum ?? Infinity;
      if (Number.isFinite(lo) && Number.isFinite(hi)) out.push(lo, hi, lo + int(hi - lo + 1));
      else out.push(...ODD.filter((v) => lo <= v && v <= hi));
    }
  }
  return out;
}

/** A random value for a schema node that holds blocks, its blocks at `depth`. `owner` names it as the alias table does. */
function fill(node, owner, depth) {
  if (node.$ref === '#') return block(depth);
  if (node.anyOf) return fill(pick(node.anyOf.filter(holds)), owner, depth);
  if (node.items) return Array.from({ length: int(4) }, () => fill(node.items, `${owner}[]`, depth));
  const out = {};
  for (const [key, prop] of Object.entries(node.properties ?? {})) {
    if (isAlias(owner, key)) continue;
    if (holds(prop)) {
      if (chance(0.7)) out[key] = fill(prop, `${owner}.${key}`, depth);
    } else if (key === 'content' && prop.items?.$ref === '#/definitions/inline') out[key] = inline();
    else if (prop.type === 'boolean' && chance(0.3)) out[key] = chance(0.5);
    else if ((key === 'label' || key === 'title') && prop.type === 'string') out[key] = text();
  }
  return out;
}

/** One random block at `depth`: often prose, else any type the schema names. */
function block(depth) {
  const type = chance(0.4) ? pick(PROSE) : pick(SCHEMA_TYPES);
  const b = swapText(base(type));
  for (const key of ['title', 'caption']) {
    if (typeof b[key] === 'string' && /\p{L}/u.test(b[key]) && BLOCKS[type].properties?.[key]?.type === 'string') b[key] = text();
  }
  for (const [key, node] of Object.entries(BLOCKS[type].properties ?? {})) {
    if (key === 'type' || key === 'id' || isAlias(type, key) || holds(node) || !chance(0.3)) continue;
    const values = choices(node);
    if (values.length) b[key] = pick(values);
  }
  if (depth < NEST_DEPTH && chance(0.5 / (depth + 1))) {
    for (const [key, node] of holders(type)) if (chance(0.7)) b[key] = fill(node, `${type}.${key}`, depth + 1);
  }
  return validate({ blocks: [b] }).ok ? b : paragraph();
}

/** `child` as the one block inside a value of `node`: in its body, blocks or children, where it has one. */
function place(node, owner, child) {
  if (node.$ref === '#') return child;
  if (node.anyOf) return place(node.anyOf.find(holds), owner, child);
  if (node.items) return [place(node.items, `${owner}[]`, child)];
  const keys = Object.entries(node.properties).filter(([k, p]) => holds(p) && !isAlias(owner, k));
  const [key, prop] = keys.find(([k]) => ['body', 'blocks', 'children'].includes(k)) ?? keys[0];
  return { [key]: place(prop, `${owner}.${key}`, child) };
}

/** Containers each holding the next, down to a paragraph at the deepest level validate takes. */
function chain(depth) {
  if (depth === MAX_DEPTH - 1) return paragraph();
  const type = pick(CONTAINERS);
  const [key, node] = pick(holders(type));
  return { type, [key]: place(node, `${type}.${key}`, chain(depth + 1)) };
}

/** Every `id` made unique, so two copies of one golden do not clash. */
function uniqueIds(x, n = { next: 0 }) {
  if (Array.isArray(x)) for (const y of x) uniqueIds(y, n);
  else if (isMap(x)) {
    if (typeof x.id === 'string' && x.id !== '') x.id = `${x.id}-${n.next++}`;
    for (const v of Object.values(x)) uniqueIds(v, n);
  }
  return x;
}

/** The blocks of the random valid doc for `seed`. Throws when the doc does not validate. */
export function randomDoc(seed) {
  rng = mulberry32(seed);
  const blocks = Array.from({ length: 1 + int(5) }, () => block(0));
  if (chance(0.03)) blocks.splice(int(blocks.length + 1), 0, chain(0));
  uniqueIds(blocks);
  const result = validate({ blocks });
  if (!result.ok) throw new Error(`random-doc: seed ${seed} made a doc that does not validate: ${JSON.stringify(result.errors.slice(0, 3))}`);
  return blocks;
}

/** The block types the schema names that `x` holds, anywhere. */
export function blockTypes(x, found = new Set()) {
  if (Array.isArray(x)) for (const y of x) blockTypes(y, found);
  else if (isMap(x)) {
    if (Object.hasOwn(BLOCKS, x.type)) found.add(x.type);
    for (const y of Object.values(x)) blockTypes(y, found);
  }
  return found;
}

/** The words a random doc got from here, as [word, field, path], paths under /blocks as the word test has them. */
export function ourWords(x, key = '', path = '/blocks', out = []) {
  if (typeof x === 'string' && key !== 'type') for (const w of wordsIn(x)) if (OURS.has(w)) out.push([w, key, path]);
  if (Array.isArray(x)) x.forEach((y, i) => ourWords(y, key, `${path}/${i}`, out));
  else if (isMap(x)) for (const k of Object.keys(x)) ourWords(x[k], k, `${path}/${k}`, out);
  return out;
}
