// The playground's Versions: snapshots of the doc (its JSON and a time) kept in the browser's
// localStorage on each download, each share link and after ten minutes of edits, at most 30 per
// doc title and 5 MB in all, the oldest dropped first. Every read and write is in try/catch: a
// store that is blocked or full turns Versions off with a note. Plain functions, so the tests run
// them without a browser.
import { stats } from '../../packages/cli/doc-stats.js';
import { parseJson } from './parse.js';
import { byteSize, overCap } from './share.js';

export const VERSIONS_KEY = 'portable-doc:playground-versions';
export const MAX_VERSIONS = 30;
export const MAX_STORE_BYTES = 5_000_000;
export const EDIT_SNAPSHOT_MS = 10 * 60 * 1000;
export const OFF_NOTE = 'Versions are off: this browser does not let the page keep them (a private window or a full store).';

const titleOf = (doc) => (doc && typeof doc.title === 'string' ? doc.title : '');

/** The kept versions, oldest first: { list } or { note } when the store refuses. */
export function readVersions(storage) {
  if (!storage) return { note: OFF_NOTE };
  try {
    const parsed = JSON.parse(storage.getItem(VERSIONS_KEY) ?? '[]');
    return { list: Array.isArray(parsed) ? parsed.filter((v) => v && typeof v.json === 'string' && Number.isFinite(v.at)) : [] };
  } catch {
    return { note: OFF_NOTE };
  }
}

/**
 * Keeps `text` as a version, `why` being 'download', 'share' or 'edits', at `now` (ms). A text that
 * does not parse or is over the playground's size limit is not kept. Past MAX_VERSIONS for its
 * title, or MAX_STORE_BYTES in all, the oldest go first. { list } after, or { note } when the store refuses.
 */
export function keepVersion(storage, text, why, now = Date.now()) {
  const read = readVersions(storage);
  if (read.note) return read;
  const parsed = typeof text === 'string' && !overCap(text) ? parseJson(text) : { ok: false };
  if (!parsed.ok) return read;
  const title = titleOf(parsed.value);
  const list = [...read.list, { at: now, why, title, json: JSON.stringify(parsed.value) }];
  const same = list.filter((v) => v.title === title);
  for (const old of same.slice(0, Math.max(0, same.length - MAX_VERSIONS))) list.splice(list.indexOf(old), 1);
  // The store's bytes through overCap, the one size rule; the newest is never dropped.
  for (let held = byteSize(JSON.stringify(list)); list.length !== 1 && overCap(held, MAX_STORE_BYTES); ) held -= byteSize(JSON.stringify(list.shift())) + 1;
  try {
    storage.setItem(VERSIONS_KEY, JSON.stringify(list));
  } catch {
    return { note: OFF_NOTE };
  }
  return { list };
}

function countsOf(json) {
  try {
    const { blocks, words } = stats(JSON.parse(json));
    return { blocks, words };
  } catch {
    return { blocks: 0, words: 0 };
  }
}

/**
 * The rows the Versions panel lists for docs titled `title`, newest first: { index, at, why, words,
 * blocks, change }, `index` its place in `list` and `change` the blocks gained or lost since the one
 * before ('+2 blocks', '-1 block', 'same blocks', or 'first' for the oldest).
 */
export function versionRows(list, title) {
  let before = null;
  const rows = [];
  list.forEach((version, index) => {
    if (version.title !== title) return;
    const { blocks, words } = countsOf(version.json);
    const n = before === null ? 0 : blocks - before;
    const change = before === null ? 'first' : n === 0 ? 'same blocks' : `${n > 0 ? '+' : ''}${n} block${Math.abs(n) === 1 ? '' : 's'}`;
    rows.push({ index, at: version.at, why: version.why, words, blocks, change });
    before = blocks;
  });
  return rows.reverse();
}

/** A version's doc for Compare ({ doc }), or { error } when its JSON no longer parses. */
export function versionDoc(version) {
  const parsed = parseJson(version?.json ?? '');
  return parsed.ok ? { doc: parsed.value } : { error: 'that version does not parse' };
}

/** Restore as one edit: the whole of `current` replaced by the version's laid-out JSON. */
export function restoreEdit(current, version) {
  const made = versionDoc(version);
  if (made.error) return made;
  return { start: 0, end: current.length, replacement: JSON.stringify(made.doc, null, 2) };
}
