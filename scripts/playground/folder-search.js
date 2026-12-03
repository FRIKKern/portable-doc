// The playground's folder search: every heading section of every doc in an open folder, ranked as
// portable-doc search ranks them (the same createIndex, BM25 and snippets). The index keeps each doc's
// text, so an edit indexes only the doc that changed and a query reads the index, never the docs.
// Plain functions, so the tests run them without a browser.
import { createIndex, queryWords } from '../../packages/cli/search-index.js';
import { MAX_FOLDER_BYTES, MAX_FOLDER_FILES } from './folder.js';
import { blocksOf } from './parse.js';
import { overCap, utf8Length } from './share.js';

// A doc's { blocks, bare }, bare for a blocks array; no blocks while its JSON does not parse.
function blocksIn(text) {
  try {
    const doc = JSON.parse(text);
    return { blocks: blocksOf(doc), bare: Array.isArray(doc) };
  } catch {
    return { blocks: [], bare: false };
  }
}

/** An empty folder index: { index, texts, bare, tooBig }, texts each indexed doc's text by path, bare the paths of blocks arrays. */
export const folderIndex = () => ({ index: createIndex(), texts: new Map(), bare: new Set(), tooBig: false });

/**
 * Brings `state` (a folderIndex) up to `folder`'s docs: a doc whose text changed is indexed again, a new one
 * added, a gone one dropped; the rest are left as they are. A folder past the playground's folder limits
 * (MAX_FOLDER_FILES docs, MAX_FOLDER_BYTES of text) is not indexed: tooBig is set. Returns the paths indexed again.
 */
export function refreshIndex(state, folder) {
  const docs = folder?.docs ?? [];
  const bytes = docs.reduce((sum, d) => sum + utf8Length(d.text), 0);
  state.tooBig = docs[MAX_FOLDER_FILES] !== undefined || overCap(bytes, MAX_FOLDER_BYTES);
  if (state.tooBig) {
    state.index = createIndex();
    state.texts = new Map();
    state.bare = new Set();
    return [];
  }
  const kept = new Set(docs.map((d) => d.path));
  for (const path of [...state.texts.keys()]) {
    if (kept.has(path)) continue;
    state.index.remove(path);
    state.texts.delete(path);
    state.bare.delete(path);
  }
  const changed = docs.filter((d) => state.texts.get(d.path) !== d.text);
  for (const d of changed) {
    const { blocks, bare } = blocksIn(d.text);
    state.index.set(d.path, blocks);
    state.texts.set(d.path, d.text);
    if (bare) state.bare.add(d.path);
    else state.bare.delete(d.path);
  }
  return changed.map((d) => d.path);
}

/**
 * The sections of `folder` that best answer `query`, from `state`'s index: search's rows
 * { file, anchor, heading, path, score, snippet, blocks }, each with `index`, its doc's place in the folder,
 * and `at`, the heading's JSON pointer in that doc as written (/blocks/2, or /2 for a bare array; '' before
 * the first heading). Blank words or only common ones find nothing.
 */
export function searchFolder(state, folder, query, { limit = 10 } = {}) {
  if (state.tooBig || typeof query !== 'string' || !queryWords(query).length) return [];
  return state.index.search(query, { limit }).map((row) => {
    const index = folder.docs.findIndex((d) => d.path === row.file);
    const at = row.path === null ? '' : state.bare.has(row.file) ? row.path.slice('/blocks'.length) : row.path;
    return { ...row, index, at };
  });
}

/** A snippet's text split at search's **word** marks: [{ text, hit }], hit for a matched word. */
export const snippetParts = (snippet) => snippet.split('**').map((text, i) => ({ text, hit: i % 2 === 1 })).filter((p) => p.text !== '');
