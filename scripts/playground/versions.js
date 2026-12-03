// The playground's Versions: snapshots of the doc (its JSON and a time) kept in the browser's
// localStorage on each download, each share link and after ten minutes of edits, so a reload, a
// bad paste or an over-eager Fix loses nothing. At most MAX_VERSIONS per doc title and
// VERSIONS_CAP_BYTES in all, the oldest dropped first. Every read and write is in try/catch: a
// store that refuses turns the panel off with a note. Plain functions, so the tests run them
// without a browser.
import { asDoc, diffDocs } from '../../packages/cli/diff-core.js';
import { stats } from '../../packages/cli/doc-stats.js';
import { parseJson } from './parse.js';
import { byteSize, overCap } from './share.js';

export const VERSIONS_KEY = 'portable-doc:playground-versions';
export const MAX_VERSIONS = 30;
export const VERSIONS_CAP_BYTES = 5_000_000;
export const EDIT_SNAPSHOT_MS = 10 * 60 * 1000;
export const VERSIONS_OFF = 'Versions are off: this browser does not let the page keep them (a private window, or its store is full).';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The title versions are kept under: the doc's title, or '(untitled)'. */
export const titleOf = (doc) => (typeof doc?.title === 'string' && doc.title.trim() ? doc.title.trim() : '(untitled)');

// The whole store, { title: [{ at, why, json }] } oldest first; null when the store refuses.
function readAll(storage) {
  if (!storage) return null;
  let raw;
  try {
    raw = storage.getItem(VERSIONS_KEY);
  } catch {
    return null;
  }
  try {
    const all = raw == null ? {} : JSON.parse(raw);
    return isMap(all) ? all : {};
  } catch {
    return {}; // a store that holds something else starts again
  }
}

// Drops the oldest version of any title until the store's JSON fits under `cap` bytes.
function capped(all, cap) {
  let json = JSON.stringify(all);
  while (byteSize(json) > cap) {
    let oldest = null;
    for (const [title, list] of Object.entries(all)) if (list.length && (!oldest || list[0].at < all[oldest][0].at)) oldest = title;
    if (!oldest) break;
    all[oldest].shift();
    if (!all[oldest].length) delete all[oldest];
    json = JSON.stringify(all);
  }
  return json;
}

/**
 * Keeps `text` as a version of its doc, `why` ('download', 'share' or 'edits') at `now` (ms).
 * { kept: true } or { kept: false } (not a doc, over the size limit, or the same as the last one);
 * { off: true } when the store refuses to read or write.
 */
export function keepVersion(storage, text, why, now, cap = VERSIONS_CAP_BYTES) {
  if (typeof text !== 'string' || overCap(text)) return { kept: false };
  const parsed = parseJson(text);
  if (!parsed.ok || !asDoc(parsed.value)) return { kept: false };
  const all = readAll(storage);
  if (!all) return { off: true };
  const title = titleOf(parsed.value);
  const json = JSON.stringify(parsed.value);
  const list = Array.isArray(all[title]) ? all[title] : [];
  if (list.at(-1)?.json === json) return { kept: false };
  list.push({ at: now, why, json });
  all[title] = list.slice(-MAX_VERSIONS);
  try {
    storage.setItem(VERSIONS_KEY, capped(all, cap));
  } catch {
    return { off: true };
  }
  return { kept: true };
}

const counted = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

// The change in blocks from `before` to `doc`, as diff counts it.
function changeOf(before, doc) {
  if (!before) return 'first kept';
  const s = diffDocs(before, doc).summary;
  const parts = [['added', s.added], ['removed', s.removed], ['moved', s.moved], ['changed', s.changed]].filter(([, n]) => n).map(([what, n]) => `${n} ${what}`);
  return parts.length ? `blocks: ${parts.join(', ')}` : s.doc ? 'doc keys changed' : 'no block changes';
}

/**
 * The versions kept for `title`, newest first: { rows: [{ at, why, words, change, doc }] }, or
 * { off: true } when the store refuses.
 */
export function listVersions(storage, title) {
  const all = readAll(storage);
  if (!all) return { off: true };
  const rows = [];
  let before = null;
  for (const version of Array.isArray(all[title]) ? all[title] : []) {
    const parsed = parseJson(String(version?.json ?? ''));
    const doc = parsed.ok ? asDoc(parsed.value) : null;
    if (!doc) continue;
    rows.push({ at: version.at, why: version.why, words: counted(stats(doc).words, 'word'), change: changeOf(before, doc), doc: parsed.value });
    before = doc;
  }
  return { rows: rows.reverse() };
}

/** Restore: one edit putting `row`'s doc in place of all of `text`, laid out as Format JSON lays it. */
export const restoreOf = (text, row) => ({ start: 0, end: text.length, replacement: JSON.stringify(row.doc, null, 2) });
