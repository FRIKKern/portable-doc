// The playground's Recent list: the last MAX_RECENT docs opened, pasted or edited here, newest first,
// in this browser's localStorage and sent nowhere. Each entry is { id, at, title, excerpt } and the
// doc's `text`, or a folder doc's `path` (its folder reopens it). Every read and write is in
// try/catch: a store that refuses gives null, and the page shows no list.
import { parseJson } from './parse.js';
import { overCap } from './share.js';

export const RECENT_KEY = 'portable-doc:playground-recent';
export const MAX_RECENT = 10;
export const RECENT_DOC_BYTES = 2_000_000;
// How long the editor's doc sits still before Recent keeps it, so typing does not rewrite the store at each pause.
export const RECENT_PAUSE_MS = 1000;
export const TOO_BIG_NOTE = `Not added to Recent: the doc is over ${RECENT_DOC_BYTES / 1_000_000} MB.`;
export const FULL_NOTE = 'Not added to Recent: this browser refused to keep it (a full or blocked store).';

const kept = (e) => e && Number.isInteger(e.id) && Number.isFinite(e.at) && typeof e.title === 'string' && (typeof e.text === 'string' || typeof e.path === 'string');
const words = (text) => text.replace(/\s+/g, ' ').trim();
// A block's inline text, one level deep: a hostile doc's nesting never reaches the stack.
const spans = (content) => (Array.isArray(content) ? content.map((c) => (typeof c?.value === 'string' ? c.value : '')).join('') : '');
const blocksOf = (doc) => (Array.isArray(doc?.blocks) ? doc.blocks : []);

/** The doc's title: its `title`, else its first heading's text, else 'Untitled doc'. */
export function titleOf(doc) {
  if (typeof doc?.title === 'string' && words(doc.title)) return words(doc.title);
  const head = blocksOf(doc).find((b) => b?.type === 'heading');
  return words(typeof head?.text === 'string' ? head.text : spans(head?.content)) || 'Untitled doc';
}

/** The first words of the doc's first block that is not a heading, at most 80 characters. */
export function excerptOf(doc) {
  for (const block of blocksOf(doc)) {
    if (!block || block.type === 'heading') continue;
    const said = words(typeof block.text === 'string' ? block.text : spans(block.content));
    if (!said) continue;
    const cut = said.slice(0, 80);
    return cut === said ? said : `${cut.trimEnd()}…`;
  }
  return '';
}

/** The kept entries, newest first: [] when there are none, null when the store is missing or refuses. */
export function readRecent(storage) {
  if (!storage) return null;
  let held;
  try {
    held = storage.getItem(RECENT_KEY);
    const list = JSON.parse(held ?? '[]');
    return Array.isArray(list) ? list.filter(kept) : [];
  } catch {
    return held === undefined ? null : []; // a damaged list starts again
  }
}

// Writes `list`, dropping the oldest while the store is full; null when it keeps none of it.
function write(storage, list) {
  for (let left = list; ; left = left.slice(0, -1)) {
    try {
      storage.setItem(RECENT_KEY, JSON.stringify(left));
      return left;
    } catch {
      if (left.length === 0 || left.length === 1) return null;
    }
  }
}

/**
 * Keeps `text` as the newest entry, at `now` (ms): the entry `id` or the folder doc `path` names
 * is moved up and updated, else a new one is made. { list, id, note }, `note` saying why the doc
 * was not kept; null when the store refuses to be read.
 */
export function keepRecent(storage, { id = null, text, path = null }, now = Date.now()) {
  const list = readRecent(storage);
  if (list === null || typeof text !== 'string') return list && { list, id, note: '' };
  if (overCap(text, RECENT_DOC_BYTES)) return { list, id, note: TOO_BIG_NOTE };
  const old = list.find((e) => (id !== null && e.id === id) || (path !== null && e.path === path));
  const parsed = parseJson(text);
  const doc = parsed.ok ? parsed.value : null;
  const entry = {
    id: old?.id ?? list.reduce((n, e) => Math.max(n, e.id), 0) + 1,
    at: now,
    title: doc ? titleOf(doc) : old?.title ?? 'Untitled doc',
    excerpt: doc ? excerptOf(doc) : old?.excerpt ?? '',
    ...(path === null ? { text } : { path }),
  };
  const written = write(storage, [entry, ...list.filter((e) => e !== old)].slice(0, MAX_RECENT));
  return written ? { list: written, id: entry.id, note: '' } : { list, id, note: FULL_NOTE };
}

/** The list without entry `id`; null when the store refuses. */
export function removeRecent(storage, id) {
  const list = readRecent(storage);
  return list && write(storage, list.filter((e) => e.id !== id));
}

/** Forgets every entry: [], or null when the store refuses. */
export function clearRecent(storage) {
  try {
    storage.removeItem(RECENT_KEY);
    return [];
  } catch {
    return null;
  }
}
