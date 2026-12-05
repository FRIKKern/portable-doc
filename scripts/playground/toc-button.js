// The toolbar's Contents button. A doc with no toc block gets one at the caret: after the top-level block
// the caret is in or after, else where toc --write puts it (after the first top-level heading, or at the
// top), at a depth picked in a small menu. A doc whose toc block toc --check calls out of date gets it
// refreshed in place, its id and other fields kept. Both build the block with toc --write's own writeToc
// (packages/cli/toc-block.js), and each is one { start, end, replacement } edit, so Undo takes it back in one step.
import { findToc, writeToc } from '../../packages/cli/toc-block.js';
import { setBlock } from './block-form.js';
import { indentOf } from './editing.js';
import { blocksOf, parseJson } from './parse.js';
import { blockLines } from './scroll-sync.js';

export const CONTENTS_DEPTHS = [1, 2, 3, 4];
export const CONTENTS_DEPTH = 2;
export const STALE_NOTE = 'Contents out of date';

// The parsed doc of `text` and its blocks list, or null when it does not parse or holds no blocks list.
function docOf(text) {
  const parsed = parseJson(text);
  if (!parsed.ok) return null;
  const doc = parsed.value;
  return Array.isArray(doc) || Array.isArray(doc?.blocks) ? { doc, blocks: blocksOf(doc) } : null;
}

/** 'none' (no toc block), 'stale' (toc --check calls it out of date), 'fresh', or null when `text` is not a doc. */
export function contentsState(text) {
  const read = docOf(text);
  if (!read) return null;
  if (!findToc(read.blocks)) return 'none';
  return writeToc(read.blocks).changed ? 'stale' : 'fresh';
}

/** The button for a contentsState: { label, title, disabled }, and `note`, the status bar's word for a stale block (or null). */
export function contentsButton(state) {
  if (state === 'stale') return { label: 'Refresh contents', title: 'Set the contents block to the headings, as portable-doc toc --write does', disabled: false, note: STALE_NOTE };
  if (state === 'fresh') return { label: 'Contents up to date', title: 'The contents block matches the headings', disabled: true, note: null };
  return { label: 'Add contents', title: 'Add a contents block at the caret, listing the headings to the depth picked', disabled: state !== 'none', note: null };
}

// The doc's own pointer for a toc path: a bare blocks array has no /blocks step.
const pointerIn = (doc, path) => (Array.isArray(doc) ? path.slice('/blocks'.length) : path);

// The edit's check: the text after it parses to `doc`, so nothing but the toc block changed.
function checked(text, edit, doc, status) {
  const out = text.slice(0, edit.start) + edit.replacement + text.slice(edit.end);
  const back = parseJson(out);
  if (!back.ok || JSON.stringify(back.value) !== JSON.stringify(doc)) return { error: 'the JSON could not take the block where it goes; Format JSON and try again' };
  return { ...edit, text: out, status };
}

/** A toc block at `depth` put into `text` at the caret offset: { text, start, end, replacement, status } or { error }. */
export function insertContents(text, caret, depth = CONTENTS_DEPTH) {
  const read = docOf(text);
  if (!read) return { error: 'the JSON does not parse into a doc; fix it first' };
  const { doc, blocks } = read;
  if (findToc(blocks)) return { error: 'the doc already has a contents block' };
  const spans = blockLines(text);
  if (spans.length === 0) return { error: 'the doc has no blocks to list' };
  // After the block the caret is in or after; a caret before the first block leaves toc --write's place.
  let at = spans.findLastIndex((span) => span.start <= caret) + 1;
  if (at === 0) at = Math.max(0, blocks.findIndex((b) => b?.type === 'heading' || /^h[1-6]$/.test(b?.type)) + 1);
  blocks.splice(at, 0, { type: 'toc', depth });
  writeToc(blocks, { depth });
  const near = spans[Math.max(0, at - 1)];
  const lineStart = text.lastIndexOf('\n', near.start - 1) + 1;
  const pad = /^[ \t]*/.exec(text.slice(lineStart, near.start))[0];
  const indent = indentOf(text);
  const json = indent === '' ? JSON.stringify(blocks[at]) : JSON.stringify(blocks[at], null, indent).split('\n').join(`\n${pad}`);
  const comma = indent === '' ? ',' : `,\n${pad}`;
  const edit = at === 0 ? { start: near.start, end: near.start, replacement: json + comma } : { start: near.end, end: near.end, replacement: comma + json };
  return checked(text, edit, doc, `Added a contents block, ${depth} ${depth === 1 ? 'level' : 'levels'} deep.`);
}

/** The doc's toc block in `text` set to its headings, in place, id kept: { text, start, end, replacement, status } or { error }. */
export function refreshContents(text) {
  const read = docOf(text);
  if (!read) return { error: 'the JSON does not parse into a doc; fix it first' };
  const { doc, blocks } = read;
  const found = findToc(blocks);
  if (!found) return { error: 'the doc has no contents block' };
  if (!writeToc(blocks).changed) return { error: 'the contents block already matches the headings' };
  const edit = setBlock(text, pointerIn(doc, found.path), () => found.block, undefined, 'Refresh contents');
  if (edit.error) return edit;
  return checked(text, edit, doc, 'Refreshed the contents block.');
}
