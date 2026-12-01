// The editor's draft, kept in the browser's localStorage so a reload or a closed tab finds it
// again. Every read and write is in try/catch: a store that is blocked, full or missing
// changes nothing, and the page opens as it would without one.
import { overCap } from './share.js';

export const DRAFT_KEY = 'portable-doc:playground-draft';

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

/** Keeps `text` as the draft; text over the cap is not kept. */
export function saveDraft(storage, text) {
  if (typeof text !== 'string' || overCap(text)) return;
  try {
    storage?.setItem(DRAFT_KEY, text);
  } catch {
    // A full or blocked store keeps no draft.
  }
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
