// The playground's Go to palette (Ctrl+P, Cmd+P on a Mac): every heading, block id and problem the
// page already lists, filtered by words in any order, folded as the Find pane folds them (the same
// fold()); Enter gives the entry's block path for the editor to select, as the Outline does.
import { fold } from '../../packages/mcp/find.js';
import { anchors } from '../../packages/cli/anchors.js';

/** How many entries the palette lists, before and after filtering. */
export const MAX_ENTRIES = 2000;

const keyOf = (...parts) => fold(parts.join(' ')).folded.toLowerCase();

/**
 * The palette's entries: { kind, label, detail, path, key }, kind 'heading', 'id', 'error' or 'problem'.
 * `outline` is headingsOf's rows, `blocks` treeOf's rows (only those with an id are listed), `checks`
 * the Check pane's errors ({ path, text }), `problems` lintOf's list ({ rule, path, message }). At most MAX_ENTRIES.
 */
export function gotoEntries({ outline = [], blocks = [], checks = [], problems = [] } = {}) {
  const ids = anchors(outline);
  const entries = [
    ...outline.map((h, i) => ({ kind: 'heading', label: h.text || '(no text)', detail: `h${h.level} #${ids[i]}`, path: h.path })),
    ...blocks.filter((b) => b.id !== null).map((b) => ({ kind: 'id', label: b.id, detail: `${b.type} ${b.path}`, path: b.path })),
    ...checks.map((c) => ({ kind: 'error', label: c.text, detail: c.path || '(the doc)', path: c.path })),
    ...problems.map((p) => ({ kind: 'problem', label: p.rule, detail: p.message, path: p.path })),
  ].slice(0, MAX_ENTRIES);
  return entries.map((e) => ({ ...e, key: keyOf(e.kind, e.label, e.detail) }));
}

/** The entries holding every word of `query`, in any order, accents and case folded; all of them for blank words. */
export function filterEntries(entries, query) {
  const words = keyOf(query ?? '').split(' ').filter(Boolean);
  if (!words.length) return entries;
  return entries.filter((e) => words.every((w) => e.key.includes(w)));
}

/**
 * What a key does in the palette with `list` shown and the entry at `index` picked: { index } to move
 * (Up and Down wrap), { close: true, path } for Enter on an entry, { close: true } for Escape, null for any other key.
 */
export function paletteKey(list, index, key) {
  const n = list.length;
  if (key === 'Escape') return { close: true };
  if (key === 'ArrowDown') return { index: n ? (index + 1) % n : 0 };
  if (key === 'ArrowUp') return { index: n ? (index - 1 + n) % n : 0 };
  if (key === 'Enter') return list[index] ? { close: true, path: list[index].path } : { index: 0 };
  return null;
}

/** Whether a key event opens the palette: Mod+P, Mod Cmd on a Mac and Ctrl elsewhere; Shift or Alt never. */
export function opensGoto(event, mac = false) {
  const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  return Boolean(mod && !event.shiftKey && !event.altKey && typeof event.key === 'string' && event.key.toLowerCase() === 'p');
}
