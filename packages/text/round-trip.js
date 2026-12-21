// SPDX-License-Identifier: Apache-2.0
// toMarkdown's round-trip mode: Markdown that fromMarkdown reads back as the same blocks,
// for every block import accepts.
// Decided by doing, never by a list of types: each block is written, read back and
// compared, so a new block type is kept the day import can read it back.

import { NAMED, QUOTED, proseHandlers } from './blocks-prose.js';
import { FOOTNOTES, layoutHandlers } from './blocks-layout.js';
import { dataHandlers } from './blocks-data.js';
import { appHandlers } from './blocks-apps.js';
import { currentNames } from './current-names.js';
import { checkFence } from './from-markdown.js';
import { frontLiteral, frontMatter } from './front-matter.js';
import { FORM, FORMS } from './front-matter-forms.js';
import { fromMarkdown } from './heading-attrs.js';
import { MAX_DEPTH } from '@portable-doc/validate';
import { isMap } from './util.js';

/** A copy of a callout that the writer writes in its `> [!tone]` form. */
const quoted = (block) => ({ ...block, [QUOTED]: true });
/** A copy of a heading with an id that the writer writes ending in ` {#id}`, or a paragraph ending in ` ^id`, as import reads ids. */
const named = (block) => ({ ...block, [NAMED]: true });
/** Whether a plan entry is its block in its own Markdown: the block, a callout's quoted copy or a heading's named one. */
const ownForm = (entry, block) => entry === block || entry[QUOTED] === true || entry[NAMED] === true || entry[FOOTNOTES] === true;
/**
 * A block's entry in its own Markdown: a callout quoted, a heading or paragraph with an id named, the doc's
 * last top-level footnote as [^n]: lines (import reads those into a footnote at the end), else the block.
 */
const ownEntry = (b, last) =>
  b.type === 'callout' ? quoted(b) : (b.type === 'heading' || b.type === 'paragraph') && typeof b.id === 'string' ? named(b) : b.type === 'footnote' && last ? { ...b, [FOOTNOTES]: true } : b;

const sortKeys = (_key, value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, value[k]])) : value;
/** The same JSON value, whatever the order of its keys. */
const same = (a, b) => JSON.stringify(a, sortKeys) === JSON.stringify(b, sortKeys);
// Read back as the same blocks once their old names are under their current names, as import
// writes them (currentNames, the fold canon compares by).
const readsBack = (markdown, blocks) => same(fromMarkdown(markdown), currentNames(blocks));
/** The fix for each value the fold of `block` loses, `write <current>`, joined; '' when it loses none. */
function dropFix(block) {
  const fixes = [];
  currentNames(block, ({ field }) => fixes.push(`write ${field}`));
  return [...new Set(fixes)].join('; ');
}

/** A block as a ```portabledoc fence holding it, in the form of a code block for the readable writer. */
const fenced = (block) => ({ type: 'code', lang: 'portabledoc', value: JSON.stringify([block]) });
/**
 * Whether a block's type is one no text writer knows, as a doc from a newer app carries. Its own
 * form is its words alone, so when import cannot splice its fence back it is still written as that
 * fence, the block whole for a reader that knows it, and listed as lost all the same.
 */
const unknownType = (b) => typeof b.type === 'string' && ![proseHandlers, layoutHandlers, dataHandlers, appHandlers].some((h) => Object.hasOwn(h, b.type));
/** What a block import cannot bring back is written as: an unknown block's fence, else the block. */
const keptAs = (b) => (unknownType(b) ? fenced(b) : b);

/** A callout's body, when it has blocks: import reads a `> [!tone]` quote's blocks back into it. */
const calloutBody = (b) => (b.type === 'callout' && isMap(b.slots) && Array.isArray(b.slots.body) && b.slots.body.length ? b.slots.body : null);
/** How many callouts deep a block's callouts in callouts go, counted to MAX_DEPTH. */
function calloutDepth(block) {
  let n = 0;
  for (let at = [block]; n < MAX_DEPTH; n++) {
    at = at.flatMap((b) => (isMap(b) && calloutBody(b)) || []);
    if (!at.length) break;
  }
  return n;
}

/**
 * A callout without its body: what its own `> [!tone]` line holds, and what import reads from
 * that line alone (no `slots` when nothing else is in it).
 */
function head(b) {
  const { slots, ...rest } = b;
  if (!isMap(slots)) return rest;
  const { body: _body, ...others } = slots;
  return Object.keys(others).length ? { ...rest, slots: others } : rest;
}

/**
 * One list of blocks, the doc's or a callout's body, planned: each kept block's entry is the
 * block (its own Markdown), a fence of it, or, for a callout, the callout with its body planned
 * in turn (`levels` maps that entry to its body's level). `lost` maps a place in `list` to why
 * the block there is not kept; `lossy` is set when it, or a level in it, lists one.
 *
 * Each level is checked on its own, a planned callout in it by its `> [!tone]` line alone: the
 * blocks in a quote read as they do outside it, so no level reads back what is under it again,
 * and the whole is read back once at the end (roundTrip).
 */
function planLevel(list, base, write, levels, depth = 0) {
  const lost = new Map();
  const kept = [];
  list.forEach((block, at) => (isMap(block) ? kept.push({ at, block }) : lost.set(at, 'not-a-block')));
  const blocks = kept.map(({ block }) => block);
  const level = { base, list, kept, blocks, lost, plan: [], lossy: false };
  // A block whose fold loses a value reads back without it, in any form: it is lost, with the fix.
  const drops = (i, block = blocks[i]) => {
    const fix = dropFix(block);
    if (fix) lost.set(kept[i].at, { reason: 'old_name_dropped', fix });
    return fix !== '';
  };
  const fence = (i) => {
    const check = checkFence([blocks[i]], new Set());
    if (check.reason) return lost.set(kept[i].at, check.reason), keptAs(blocks[i]);
    if (drops(i)) return blocks[i];
    const f = fenced(blocks[i]);
    return readsBack(write([f]), [blocks[i]]) ? f : (lost.set(kept[i].at, 'changed'), blocks[i]);
  };
  // A callout with a body, in its own Markdown, its body planned as a level of its own: each
  // block in it is itself, a fence, or listed under its own path. Only while the deepest body
  // stays within MAX_DEPTH, as far as import reads quotes in quotes. A block of the body that cannot be kept is in
  // a fence of the whole callout too, so no such fence is tried for it.
  const nest = (i) => {
    if (drops(i, head(blocks[i]))) return blocks[i];
    const line = quoted(head(blocks[i]));
    if (!readsBack(write([line]), [head(blocks[i])])) return fence(i);
    const inner = planLevel(blocks[i].slots.body, `${base}/${kept[i].at}/slots/body`, write, levels, depth + 1);
    const entry = { ...line, slots: { ...blocks[i].slots, body: inner.plan } };
    levels.set(entry, inner);
    return entry;
  };
  // Any other block in its own Markdown, a callout in its `> [!tone]` form, a heading with its
  // {#id} (one import would not take, a space or brace in it, reads back as text), else a fence.
  const own = (i) => {
    if (drops(i)) return blocks[i];
    const entry = ownEntry(blocks[i], depth === 0 && i === blocks.length - 1);
    return readsBack(write([entry]), [blocks[i]]) ? entry : fence(i);
  };
  level.plan = blocks.map((block, i) => (calloutBody(block) && depth + calloutDepth(block) < MAX_DEPTH ? nest(i) : own(i)));
  const { plan } = level;
  // A planned callout stands in as its line alone, and is never fenced for its neighbours.
  const shown = (entry) => (levels.has(entry) ? head(entry) : entry);
  const wanted = (i) => (levels.has(plan[i]) ? head(blocks[i]) : blocks[i]);
  const lossyAt = (i) => lost.has(kept[i].at) || levels.get(plan[i])?.lossy === true;
  if (!readsBack(write(plan.map(shown)), blocks.map((_, i) => wanted(i)))) {
    for (let i = 1; i < plan.length; i++) {
      if (!ownForm(plan[i], blocks[i]) || levels.has(plan[i]) || lossyAt(i) || lossyAt(i - 1)) continue;
      if (!readsBack(write([shown(plan[i - 1]), plan[i]]), [wanted(i - 1), blocks[i]])) plan[i] = fence(i);
    }
  }
  level.lossy = plan.some((_, i) => lossyAt(i)) || lost.size > 0;
  return level;
}

/** Whether a level, or one nested in it, lists a block it cannot keep, as it stands now. */
const lossy = (level, levels) => level.lost.size > 0 || level.plan.some((entry) => levels.has(entry) && lossy(levels.get(entry), levels));

// Fences and headings' {#id}s are counted in the order import reads them, a callout's body where
// the callout is, so one that reuses an earlier one's id is lost, and written as its block: import
// takes an id once in the doc (a heading's {#id} an earlier or later fence has stays text).
function claimIds(level, used, levels) {
  level.plan.forEach((entry, i) => {
    if (levels.has(entry)) return claimIds(levels.get(entry), used, levels);
    const isNamed = entry[NAMED] === true;
    if (!isNamed && ownForm(entry, level.blocks[i])) return;
    const check = isNamed ? (used.has(entry.id) ? { reason: 'id' } : { ids: [entry.id] }) : checkFence([level.blocks[i]], used);
    if (check.reason) return level.lost.set(level.kept[i].at, check.reason), (level.plan[i] = keptAs(level.blocks[i]));
    for (const id of check.ids) used.add(id);
  });
}

/** Every block a level and those nested in it could not keep, in document order, as `lost` lists them. */
function collect(level, levels, out = []) {
  const index = new Map(level.kept.map(({ at }, i) => [at, i]));
  level.list.forEach((block, at) => {
    if (level.lost.has(at)) {
      return out.push({
        path: `${level.base}/${at}`,
        id: isMap(block) && typeof block.id === 'string' ? block.id : null,
        type: isMap(block) && typeof block.type === 'string' ? block.type : null,
        ...(typeof level.lost.get(at) === 'string' ? { reason: level.lost.get(at) } : level.lost.get(at)),
      });
    }
    const inner = levels.get(level.plan[index.get(at)]);
    if (inner) collect(inner, levels, out);
  });
  return out;
}

/**
 * `doc`'s blocks as Markdown that fromMarkdown reads back as exactly those blocks: ids,
 * inline shapes, every field. `write` is the writer (blocks → Markdown), which writes a callout
 * as `> [!tone]` in this mode. Returns { markdown, lost }: `lost` lists each block it could not
 * keep as { path, id, type, reason }, in the shape of the importer's kept-back fences, and is
 * empty when the whole comes back.
 *
 * Each block is written in its own Markdown when that reads back as the block, else, for a
 * callout with a body, in its own Markdown with each block of its body decided the same way,
 * else as a portabledoc fence when import splices that back (checkFence, the importer's own
 * rule). A block neither brings back keeps its own form (a block of a type no writer knows, its
 * fence) and is listed, with the fence's reason;
 * inside a callout's body its path is the callout's plus `/slots/body/<n>`. Then each list is
 * read back whole: where a block and the one before it read back as something else together
 * (an emphasised paragraph right after a diagram reads as its caption), the second is fenced.
 * Fences are counted in order, as import counts them, so one that reuses an earlier fence's id
 * is lost. Never throws for a lost block.
 */
export function roundTrip(doc, write) {
  const writeBody = (blocks) => {
    const body = write(blocks);
    // A leading --- with another one later is taken as front matter. *** is also a thematic break.
    return body.startsWith('---\n') && frontMatter(body).lines > 0 ? '***' + body.slice(3) : body;
  };
  const levels = new Map();
  const top = planLevel(doc, '/blocks', writeBody, levels);
  claimIds(top, new Set(), levels);
  const markdown = writeBody(top.plan);
  // Never silently lossy: if the whole still does not come back and no block is listed, list
  // every block written in its own form and every callout written so, the only ones a neighbour
  // can have changed.
  if (!lossy(top, levels) && !readsBack(markdown, top.blocks)) top.plan.forEach((entry, i) => ownForm(entry, top.blocks[i]) && top.lost.set(top.kept[i].at, 'neighbours'));
  return { markdown, lost: collect(top, levels) };
}

// Front matter as import reads it (portable-doc import): `key: value` lines between --- lines,
// the key a name, the value plain text or quoted. A value is written plain only when it reads
// back as itself plain; else in single quotes, a quote in it doubled. A line break cannot be:
// \r, \n, or U+2028/U+2029, which front-matter.js reads as breaks too (a key line holding one
// drops every key, the block read back as a divider and text).
const BREAK = /[\r\n\u2028\u2029]/;
const KEY = /^[A-Za-z_][\w-]*$/;
const PLAIN_VALUE = /^[A-Za-z][\w ,.()/-]*$/;
const NOT_STRING = /^(?:null|true|false|yes|no|on|off)$/i;
const frontValue = (v) => (PLAIN_VALUE.test(v) && /\S$/.test(v) && !NOT_STRING.test(v) ? v : `'${v.replaceAll("'", "''")}'`);
// A list of strings is written as a flow list, [a, b]; an item with a comma is quoted.
const listValue = (vs) => `[${vs.map((v) => (v.includes(',') ? `'${v.replaceAll("'", "''")}'` : frontValue(v))).join(', ')}]`;
const listOk = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string' && !BREAK.test(s));
const pointer = (k) => k.replaceAll('~', '~0').replaceAll('/', '~1');

// The --- form: a key a name, a value text, a list of it, true, false or a plain decimal.
const YAML = {
  value: (key, v, isMeta) => (!KEY.test(key) ? undefined : typeof v === 'string' && !BREAK.test(v) ? frontValue(v) : !isMeta ? undefined : listOk(v) ? listValue(v) : frontLiteral(v)),
  block: (pairs) => `---\n${pairs.map(([key, text]) => `${key}: ${text}`).join('\n')}\n---\n`,
};

/**
 * A doc's title and meta as front matter, { text, lost }: `text` is '' when there is nothing to
 * write; a meta list of strings is written as [a, b], and a meta true, false or plain decimal
 * as is (draft: true, weight: 10). A title that is not a string, a meta value not one of those,
 * one that holds a line break, or one whose key import
 * cannot read back (a meta `title`, a key that is not a name) is left out and listed in `lost`
 * as { path, id: null, type: null, reason: 'front_matter' }. A meta FORM of 'toml' or 'json'
 * writes Hugo's +++ or JSON form instead (front-matter-forms.js), FORM itself not written; any other FORM is lost.
 */
export function frontMatterOf(doc, forced) {
  const pairs = [];
  const lost = [];
  if (!isMap(doc)) return { text: '', lost };
  const miss = (path) => lost.push({ path, id: null, type: null, reason: 'front_matter' });
  // `forced` ('toml' or 'yaml', toMarkdown's frontMatter option) picks the form over the meta's FORM.
  const form = forced ?? (isMap(doc.meta) && Object.hasOwn(doc.meta, FORM) ? doc.meta[FORM] : undefined);
  const writer = form === 'toml' || form === 'json' ? FORMS[form] : YAML;
  const add = (key, value, path) => {
    const text = key === undefined ? undefined : writer.value(key, value, path !== '/title');
    if (text === undefined) miss(path);
    else pairs.push([key, text]);
  };
  if (Object.hasOwn(doc, 'title')) add('title', doc.title, '/title');
  if (isMap(doc.meta)) {
    for (const [k, v] of Object.entries(doc.meta)) {
      if (k !== FORM) add(k === 'title' ? undefined : k, v, `/meta/${pointer(k)}`);
      else if (writer === YAML && !forced) miss(`/meta/${pointer(k)}`);
    }
  } else if (Object.hasOwn(doc, 'meta')) miss('/meta');
  // A +++ or JSON doc keeps its form even with nothing else to write.
  return { text: pairs.length || (writer !== YAML && !forced) ? writer.block(pairs) : '', lost };
}
