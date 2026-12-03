// The playground's Go to palette (Ctrl+P, Cmd+P on a Mac): every heading, block id and Check-tab
// problem in one list, filtered by words in any order, folded as Find folds them (the same fold()).
// The rows come from what the page already works out: the Outline's headingsOf, the Blocks tab's
// treeOf and the Check tab's checkTabOf rows. No browser needed: tests call these.
import { fold } from '../../packages/mcp/find.js';
import { anchors } from '../../packages/cli/anchors.js';
import { prettyBytes } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/** How many entries the palette lists; past it, like the Blocks tab, it only counts the rest. */
export const MAX_ENTRIES = 2000;

// Text as the filter reads it: folded as Find folds it, lower case, one space between words.
const plain = (text) => fold(String(text)).folded.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The palette's entries: { list: [{ kind, label, detail, path, words }], more }, headings first (with
 * their level and #anchor), then block ids, then problems, each in document order; list capped at
 * `cap`, more the count past it. `outline` is headingsOf's rows, `tree` treeOf's result and `rows` the
 * Check tab's rows (checkTabOf); paths point into the doc as written, the block a pick selects.
 */
export function gotoEntries({ outline = [], tree, rows } = {}, cap = MAX_ENTRIES) {
  const names = anchors(outline);
  const all = [
    ...outline.map((h, i) => ({ kind: 'heading', label: h.text === '' ? '(no text)' : h.text, detail: `h${h.level} #${names[i]}`, path: h.path })),
    ...(tree?.rows ?? []).filter((r) => r.id !== null).map((r) => ({ kind: 'id', label: `#${r.id}`, detail: r.type, path: r.path })),
    ...(rows ?? []).map((r) => ({ kind: 'problem', label: r.message, detail: `${r.check} ${r.rule}`, path: r.path })),
  ];
  const list = all.slice(0, cap).map((e) => ({ ...e, words: plain(`${e.kind} ${e.label} ${e.detail}`) }));
  return { list, more: all.length - list.length };
}

/** The entries holding every word of `typed`, in any order, accents and case folded; blank keeps them all. */
export function filterEntries(list, typed) {
  const words = plain(typed ?? '').split(' ').filter(Boolean);
  return words.length === 0 ? list : list.filter((e) => words.every((w) => e.words.includes(w)));
}

/** The index `by` steps from `index` in a list of `count` entries, wrapping round; 0 for an empty list. */
export const stepIndex = (index, by, count) => (count === 0 ? 0 : (((index + by) % count) + count) % count);

/** The block path Enter on entry `index` selects, or null when there is none. */
export const pathOf = (list, index) => list[index]?.path ?? null;

/** Whether the palette filters on each keystroke: only for a doc within the editor's cap; past it, on Enter. */
export const filtersLive = (doc) => doc === undefined || !overCap(prettyBytes(doc, MAX_DOC_BYTES));
