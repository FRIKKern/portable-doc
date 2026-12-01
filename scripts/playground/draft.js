// The editor's draft, kept in the browser's localStorage so a reload or a closed tab finds it
// again. Every read and write is in try/catch: a store that is blocked, full or missing
// changes nothing, and the page opens as it would without one.
import { overCap } from './share.js';

export const DRAFT_KEY = 'portable-doc:playground-draft';
export const DRAFT_AT_KEY = 'portable-doc:playground-draft-at';

/** The page's localStorage, or null when the browser has none or refuses it. */
export function pageStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The saved draft's text, or null when there is none, it is over the cap, or the store refuses. */
export function readDraft(storage) {
  try {
    const text = storage?.getItem(DRAFT_KEY);
    return typeof text === 'string' && text !== '' && !overCap(text) ? text : null;
  } catch {
    return null;
  }
}

/** Keeps `text` as the draft, and `now` (ms) as when it last changed; text over the cap is not kept. */
export function saveDraft(storage, text, now = Date.now()) {
  if (typeof text !== 'string' || overCap(text)) return;
  try {
    storage?.setItem(DRAFT_KEY, text);
    storage?.setItem(DRAFT_AT_KEY, String(now));
  } catch {
    // A full or blocked store keeps no draft.
  }
}

/** When the draft last changed (ms), or null when it has no time (saved before times were kept) or the store refuses. */
export function readDraftAt(storage) {
  try {
    const at = Number(storage?.getItem(DRAFT_AT_KEY) ?? NaN);
    return Number.isFinite(at) && at > 0 ? at : null;
  } catch {
    return null;
  }
}

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const sameYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const otherYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** When `at` was, said from `now`: 'today at 14:02', '28 Nov', or '28 Nov 2025' in another year. */
export function draftAge(at, now) {
  const then = new Date(at);
  const today = new Date(now);
  if (then.toDateString() === today.toDateString()) return `today at ${clock.format(then)}`;
  return (then.getFullYear() === today.getFullYear() ? sameYear : otherYear).format(then);
}

export const REPLACED_KEY = 'portable-doc:playground-replaced';

/**
 * The Undo a replace offers: { undo: previousText } when `nextText` takes the place of a
 * different, non-empty `previousText`, else null (nothing would come back).
 */
export function replaced(previousText, nextText) {
  return typeof previousText === 'string' && previousText !== '' && previousText !== nextText ? { undo: previousText } : null;
}

/** Keeps the text a replace threw out under its own key; text over the cap is not kept. */
export function saveReplaced(storage, text) {
  if (typeof text !== 'string' || overCap(text)) return;
  try {
    storage?.setItem(REPLACED_KEY, text);
  } catch {
    // A full or blocked store keeps no copy.
  }
}
