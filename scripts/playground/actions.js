// Every playground action in one table: the toolbar draws its buttons from the rows marked `bar`, the
// Theme menu its options from the theme rows, and the command palette (Ctrl+Shift+P, Cmd+Shift+P on a
// Mac) lists every row by name, with where it lives and its keys from the shortcuts table. main.jsx
// runs a row by its id through runAction, so a row added here is in all three. No browser needed: tests call these.
import { fold } from '../../packages/mcp/find.js';
import { textTabsOf } from './outputs.js';
import { keysFor, SHORTCUTS } from './shortcuts.js';
import { THEME_CHOICES } from './theme.js';

/** The output tabs Download saves, [id, label]: the Render tab's JSON, HTML and every text tab. */
export const DOWNLOAD_TABS = [['render', 'Render'], ['html', 'HTML'], ...textTabsOf()];

/** The Theme menu's choices, [id, label]. */
export const THEME_ROWS = THEME_CHOICES.map((id) => [id, id[0].toUpperCase() + id.slice(1)]);

const BAR = 'Toolbar';

// { id, name, where, bar (a toolbar button), title, shortcut ('pane:action' of its SHORTCUTS row) }
export const ACTIONS = [
  { id: 'format', name: 'Format JSON', where: BAR, bar: true, shortcut: 'editor:format' },
  { id: 'type-first', name: 'Type and id first', where: BAR, bar: true, title: 'Lay the JSON out as portable-doc format --canonical does' },
  { id: 'share', name: 'Share link', where: BAR, bar: true, shortcut: 'editor:share' },
  { id: 'copy-rich', name: 'Copy as rich text', where: BAR, bar: true, title: 'Copy the doc as rich text (HTML and plain text) to paste formatted into Google Docs, Word or an email' },
  { id: 'paste-markdown', name: 'Paste Markdown', where: BAR, bar: true },
  { id: 'open-file', name: 'Open file', where: BAR, bar: true },
  { id: 'open-folder', name: 'Open folder', where: BAR, bar: true, title: 'Open every doc in a folder, with a file list; nothing is uploaded' },
  { id: 'scroll-sync', name: 'Scroll sync', where: BAR, bar: true, title: 'Scroll the JSON and the Render preview together, and outline the block the caret is in' },
  { id: 'shortcuts', name: 'Shortcuts', where: BAR, bar: true, title: 'Every keyboard shortcut (press ?)', shortcut: 'page:shortcuts' },
  { id: 'contents', name: 'Add or refresh contents', where: BAR, bar: true },
  { id: 'goto', name: 'Go to a heading, block id or problem', where: 'Anywhere', shortcut: 'everywhere:goto' },
  { id: 'link', name: 'Link the selected words', where: 'Render preview', shortcut: 'page:link' },
  { id: 'fix-all', name: 'Fix all lint problems', where: 'Lint tab' },
  { id: 'download', name: 'Download the open tab', where: 'Output', shortcut: 'editor:download' },
  ...DOWNLOAD_TABS.map(([tab, label]) => ({ id: `download:${tab}`, name: `Download as ${tab === 'render' ? 'JSON' : label}`, where: 'Output' })),
  ...THEME_ROWS.map(([theme, label]) => ({ id: `theme:${theme}`, name: `Theme: ${label}`, where: 'Theme menu' })),
];

/** The row of `id`, or undefined. */
export const actionById = (id, actions = ACTIONS) => actions.find((row) => row.id === id);

/** A row's keys as the reader's platform names them, from its SHORTCUTS row; '' for none. */
export function keysOfAction(row, mac = false, rows = SHORTCUTS) {
  const found = row?.shortcut ? rows.find((r) => `${r.pane}:${r.action}` === row.shortcut) : undefined;
  return found ? keysFor(found.keys, mac) : '';
}

const plain = (text) => fold(String(text)).folded.toLowerCase().replace(/\s+/g, ' ').trim();

// Whether every letter of `word` is in `token`, in order.
const inOrder = (word, token) => {
  let from = 0;
  for (const ch of word) {
    const at = token.indexOf(ch, from);
    if (at === -1) return false;
    from = at + 1;
  }
  return true;
};

// How well a typed word fits one word of the name: 4 whole, 3 its start, 1 its letters in order, 0 not at all.
const fit = (word, token) => (token === word ? 4 : token.startsWith(word) ? 3 : inOrder(word, token) ? 1 : 0);

/**
 * The palette's list for `typed`: every row whose name or place holds each typed word (whole, its start,
 * or its letters in order), best fit first; ties and a blank filter put the `recent` ids first, newest first.
 */
export function rankActions(actions, typed, recent = []) {
  const words = plain(typed ?? '').split(' ').filter(Boolean);
  const scored = actions.map((row, order) => {
    const tokens = plain(`${row.name} ${row.where}`).split(' ');
    const fits = words.map((word) => tokens.map((token) => fit(word, token)).reduce((best, n) => (n > best ? n : best), 0));
    const seen = recent.indexOf(row.id);
    return { row, order, score: fits.reduce((sum, n) => sum + n, 0), miss: fits.includes(0), seen: seen === -1 ? Infinity : seen };
  });
  return scored.filter((s) => !s.miss).sort((a, b) => b.score - a.score || a.seen - b.seen || a.order - b.order).map((s) => s.row);
}

/** The id Enter on entry `index` runs, or null when there is none. */
export const actionAt = (list, index) => list[index]?.id ?? null;

/** Runs `id` through `run`, one function per id; download:<tab> calls run.download(tab), theme:<id> run.theme(id). */
export function runAction(id, run) {
  const [kind, arg] = String(id).split(':');
  if (arg !== undefined && (kind === 'download' || kind === 'theme')) return run[kind]?.(arg);
  return run[id]?.();
}

export const RECENT_ACTIONS_KEY = 'portable-doc:playground-recent-actions';
const KEPT = 5;

/** The ids of the actions the viewer ran last, newest first; none when nothing is kept or the store refuses. */
export function recentActions(storage) {
  try {
    const kept = JSON.parse(storage?.getItem(RECENT_ACTIONS_KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((id) => typeof id === 'string').slice(0, KEPT) : [];
  } catch {
    return [];
  }
}

/** Keeps `id` as the newest run action and gives the new list; a store that refuses changes nothing. */
export function rememberAction(storage, id) {
  const next = [id, ...recentActions(storage).filter((kept) => kept !== id)].slice(0, KEPT);
  try {
    storage?.setItem(RECENT_ACTIONS_KEY, JSON.stringify(next));
  } catch {
    // A blocked or full store: the list lasts this visit only.
  }
  return next;
}
