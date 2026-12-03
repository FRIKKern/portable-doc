// The playground's Go to palette (Ctrl+P, Cmd+P on a Mac): every heading, block id and problem in one
// list, filtered by words in any order, folded as find folds them (accents, case, ligatures). Built
// from what the panes already list: the outline, the Blocks tab's rows, the Check pane and the Lint tab.
import { fold } from '../../packages/mcp/find.js';
import { anchors } from '../../packages/cli/anchors.js';

/** The palette lists at most this many entries. */
export const MAX_ENTRIES = 2000;
export const KIND_NAMES = { heading: 'Heading', id: 'Block id', check: 'Check', lint: 'Lint' };

const folded = (s) => fold(s.toLowerCase()).folded;

/**
 * The palette's entries, headings first, then block ids, Check errors and lint problems, at most `cap`:
 * [{ kind, label, detail, path, words }]. `outline` as headingsOf gives it, `blocks` as treeOf's rows,
 * `checks` as the Check pane's rows ({ path, text }), `problems` as lintOf's list. `words` is what filters.
 */
export function gotoEntries({ outline = [], blocks = [], checks = [], problems = [] }, cap = MAX_ENTRIES) {
  const out = [];
  const add = (kind, label, detail, path) => out.push({ kind, label, detail, path });
  const names = anchors(outline);
  outline.forEach((h, i) => add('heading', h.text || '(no words)', `H${h.level} #${names[i]}`, h.path));
  for (const row of blocks) if (row.id) add('id', `#${row.id}`, row.type, row.path);
  for (const check of checks) add('check', check.text, check.path || '(the doc)', check.path);
  for (const problem of problems) add('lint', problem.message, `${problem.rule} ${problem.path}`, problem.path);
  // Only the entries kept are folded for filtering.
  return out.slice(0, cap).map((e) => ({ ...e, words: folded(`${e.label} ${e.detail} ${KIND_NAMES[e.kind]}`) }));
}

/** The entries holding every word of `query`, in any order; a blank query keeps them all. */
export function filterGoto(entries, query) {
  const words = folded(typeof query === 'string' ? query : '').split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter((entry) => words.every((word) => entry.words.includes(word)));
}

/** Ctrl+P, or Cmd+P on a Mac, with no Shift or Alt: the key that opens the palette. */
export function isGotoKey(event, mac = false) {
  const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  return Boolean(mod && !event.shiftKey && !event.altKey && typeof event.key === 'string' && event.key.toLowerCase() === 'p');
}

/**
 * What a key does in the palette with entry `index` of `list` marked: { index } for Up and Down (wrapping),
 * { path } for Enter on an entry, { close: true } for Escape, null for any other key.
 */
export function gotoKey(key, index, list) {
  if (key === 'Escape') return { close: true };
  if (!list.length) return null;
  if (key === 'ArrowDown') return { index: (index + 1) % list.length };
  if (key === 'ArrowUp') return { index: (index - 1 + list.length) % list.length };
  if (key === 'Enter') return { path: list[Math.min(Math.max(index, 0), list.length - 1)].path };
  return null;
}
