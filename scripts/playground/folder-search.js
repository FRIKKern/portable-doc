// The playground's folder search: every heading section of every doc in an Open folder, ranked as
// portable-doc search ranks them (the same index code, bundled), a click opening the doc at its heading.
// Plain functions on a plain folder, so the tests run them without a browser.
import { createIndex, queryWords } from '../../packages/cli/search-index.js';
import { MAX_FOLDER_BYTES, MAX_FOLDER_FILES } from './folder.js';
import { overCap, utf8Length } from './share.js';

// A doc's blocks as search reads them: a list, or a doc's blocks; text that is not a doc has none.
function blocksOf(text) {
  try {
    const doc = JSON.parse(text);
    if (Array.isArray(doc)) return { blocks: doc, bare: true };
    return { blocks: doc && typeof doc === 'object' && Array.isArray(doc.blocks) ? doc.blocks : [], bare: false };
  } catch {
    return { blocks: [], bare: false };
  }
}

/**
 * The search index of `folder`, `kept` the one built before (or null): only docs whose text changed are
 * indexed again, in place, so their order stays the folder's. A folder past the folder limits (files or
 * bytes in all) gets no index: { index: null, ... }.
 */
export function folderIndex(folder, kept = null) {
  const paths = folder.docs.map((d) => d.path);
  const fresh = !kept?.index || kept.paths.join('\n') !== paths.join('\n');
  const state = fresh ? { index: createIndex(), texts: new Map(), bytes: new Map(), bare: new Set(), paths } : { ...kept };
  // UTF-8 bytes are counted for changed docs only, so an edit does not walk the whole folder.
  for (const doc of folder.docs) if (state.texts.get(doc.path) !== doc.text) state.bytes.set(doc.path, utf8Length(doc.text));
  let total = 0;
  for (const n of state.bytes.values()) total += n;
  if (MAX_FOLDER_FILES in folder.docs || overCap(total, MAX_FOLDER_BYTES)) return { index: null, texts: new Map(), bytes: new Map(), bare: new Set(), paths };
  for (const doc of folder.docs) {
    if (state.texts.get(doc.path) === doc.text) continue;
    const { blocks, bare } = blocksOf(doc.text);
    state.index.set(doc.path, blocks);
    if (bare) state.bare.add(doc.path);
    else state.bare.delete(doc.path);
    state.texts.set(doc.path, doc.text);
  }
  return state;
}

/**
 * The sections of the indexed folder that best answer `query`, best first, read from the index alone:
 * [{ index, file, anchor, heading, path, pointer, score, snippet }], `index` the doc's place in the folder,
 * `path` the heading's block path as search --json gives it and `pointer` where it sits in the doc's JSON
 * (a bare list of blocks has no /blocks).
 * Empty for no index, or words that are all common ones.
 */
export function searchFolder(state, query, { limit = 10 } = {}) {
  if (!state?.index || !queryWords(query ?? '').length) return [];
  return state.index.search(query, { limit }).map((r) => ({
    index: state.paths.indexOf(r.file),
    file: r.file,
    anchor: r.anchor,
    heading: r.heading,
    path: r.path,
    pointer: r.path !== null && state.bare.has(r.file) ? r.path.slice('/blocks'.length) : r.path,
    score: r.score,
    snippet: r.snippet,
  }));
}
