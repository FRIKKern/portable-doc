// The Versions panel: snapshots of the editor's doc ({ at, json }) kept in the browser's storage on
// each download, each share link and after ten minutes of edits, at most MAX_VERSIONS per doc title,
// the whole store at most STORE_BYTES, oldest dropped first. A doc over the playground's size limit
// is not kept. Every read and write is in try/catch: a store that is blocked or full gives { note }
// and the panel shows that note instead. Plain functions, so the tests run them without a browser.
import { stats } from '../../packages/cli/doc-stats.js';
import { parseJson } from './parse.js';
import { overCap, utf8Length } from './share.js';

export const VERSIONS_KEY = 'portable-doc:playground-versions';
export const MAX_VERSIONS = 30;
export const STORE_BYTES = 5_000_000;
export const EDIT_SNAPSHOT_MS = 10 * 60 * 1000;
const UNAVAILABLE = 'Versions are off: this browser does not let the page keep them (a private window, or its storage is full).';

/** The title snapshots of `doc` are kept under: its title, or '(untitled)'. */
export const titleOf = (doc) => (typeof doc?.title === 'string' && doc.title.trim() ? doc.title.trim() : '(untitled)');

/** Every kept snapshot, { title: [{ at, json }, ...] } oldest first, as { all } or { note } when the store refuses. */
export function readVersions(storage) {
  try {
    if (!storage) return { note: UNAVAILABLE };
    const parsed = JSON.parse(storage.getItem(VERSIONS_KEY) ?? '{}');
    return { all: parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {} };
  } catch {
    return { note: UNAVAILABLE };
  }
}

// Drops the oldest snapshot of any title until the stored text fits in `limit` bytes.
function capped(all, limit) {
  let text = JSON.stringify(all);
  while (utf8Length(text) > limit) {
    let oldest = null;
    for (const [title, list] of Object.entries(all)) if (list.length && (!oldest || list[0].at < all[oldest][0].at)) oldest = title;
    if (oldest === null) break;
    all[oldest].shift();
    if (!all[oldest].length) delete all[oldest];
    text = JSON.stringify(all);
  }
  return text;
}

/**
 * Keeps the editor's `text` as a snapshot at `now`: { kept: true, title }, { kept: false } when there
 * is nothing new to keep (it does not parse, is over the size limit, or matches the last snapshot),
 * or { note } when the store refuses. `limit` is the store's cap in bytes.
 */
export function keepVersion(storage, text, now = Date.now(), limit = STORE_BYTES) {
  if (typeof text !== 'string' || overCap(text)) return { kept: false };
  const parsed = parseJson(text);
  if (!parsed.ok || !Array.isArray(parsed.value?.blocks)) return { kept: false };
  const read = readVersions(storage);
  if (read.note) return read;
  const { all } = read;
  const title = titleOf(parsed.value);
  const json = JSON.stringify(parsed.value);
  const list = Array.isArray(all[title]) ? all[title] : [];
  if (list.at(-1)?.json === json) return { kept: false };
  all[title] = [...list, { at: now, json }].slice(-MAX_VERSIONS);
  try {
    storage.setItem(VERSIONS_KEY, capped(all, limit));
    return { kept: true, title };
  } catch {
    return { note: UNAVAILABLE };
  }
}

const counted = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The snapshots of `title`, newest first: { at, json, words, blocks, change }, `change` the blocks gained or lost since the one before. */
export function versionRows(all, title) {
  let before = null;
  const rows = (all?.[title] ?? []).map((version) => {
    const doc = JSON.parse(version.json);
    const { words, blocks } = stats(doc);
    const diff = before === null ? null : blocks - before;
    before = blocks;
    const change = diff === null ? 'first kept' : diff === 0 ? 'same blocks' : `${diff > 0 ? '+' : '−'}${counted(Math.abs(diff), 'block')}`;
    return { at: version.at, json: version.json, words, blocks, change };
  });
  return rows.reverse();
}

/** The text Restore puts in the editor for a snapshot's `json`: the doc laid out as Format JSON lays it out. */
export const restoreText = (json) => JSON.stringify(JSON.parse(json), null, 2);

/** True once edits that began at `editedFrom` (ms, null when none since the last snapshot) have run ten minutes by `now`. */
export const editSnapshotDue = (editedFrom, now) => editedFrom !== null && now - editedFrom >= EDIT_SNAPSHOT_MS;
