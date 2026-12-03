// SPDX-License-Identifier: Apache-2.0
// The excerpt tool on a list of { name, doc }: one listing of the docs' titles, excerpts, dates and tags,
// newest first, by the code portable-doc excerpt --index runs (indexRow and indexListing in
// ../cli/commands/excerpt.js). tools/excerpt.js takes the arguments.

import path from 'node:path';
import { indexListing, indexRow } from '../cli/commands/excerpt.js';
import { bad, checkDoc, isMap } from './tool-kit.js';

export const MAX_EXCERPT_DOCS = 500;

const quoted = (s) => JSON.stringify(s.slice(0, 80));
// A name a folder could hold: a relative path such as guide/setup.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');

/** The list checked; InvalidParams for a bad entry, a name given twice or too many docs. */
function named(docs, size) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_EXCERPT_DOCS) throw bad(`docs must be an array of 1 to ${MAX_EXCERPT_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name must be a relative file name such as guide/setup.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  return docs;
}

/**
 * { items: [{ path, title, excerpt, date, updated, tags, words, minutes, draft }], tags? } for a list of { name, doc }:
 * the listing portable-doc excerpt --index writes for a folder holding those docs under those names (its docs as
 * items), each excerpt cut by `want`; drafts left out unless `drafts`, and with `byTag` each tag's paths.
 */
export function excerptSets(docs, size, want, { drafts = false, byTag = false } = {}) {
  const listing = indexListing(named(docs, size).map(({ name, doc }) => indexRow(doc, name, want)), { drafts, byTag });
  return { items: listing.docs, ...(byTag ? { tags: listing.tags } : {}) };
}
