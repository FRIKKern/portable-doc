// SPDX-License-Identifier: Apache-2.0
// The excerpt tool on a list of { name, doc }: one listing of their titles, excerpts, dates, tags and sizes,
// newest first, by the code the CLI lists a folder with (../cli/excerpt-index.js). tools/excerpt.js takes the
// arguments.

import path from 'node:path';
import { excerptIndex } from '../cli/excerpt-index.js';
import { bad, checkDoc, isMap } from './tool-kit.js';

export const MAX_EXCERPT_DOCS = 500;

const quoted = (s) => JSON.stringify(s.slice(0, 80));
// A name a folder could hold: a relative path such as posts/hello.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');

/**
 * { items, tags? } for a list of { name, doc }, as excerptIndex lists those docs written as files under those
 * names; InvalidParams for a bad entry, a name given twice or a list of the wrong length.
 */
export function excerptSets(docs, size, { want, drafts = false, byTag = false }) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_EXCERPT_DOCS) throw bad(`docs must be an array of 1 to ${MAX_EXCERPT_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name must be a relative file name such as posts/hello.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  return excerptIndex(docs.map(({ name, doc }) => ({ path: name, doc })), { want, drafts, byTag });
}
