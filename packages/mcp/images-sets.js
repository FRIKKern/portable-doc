// SPDX-License-Identifier: Apache-2.0
// The images tool on a list of { name, doc }: every image across the set, each row with its doc's name, by
// the walk portable-doc images <folder> runs, and each src more than one doc uses with the alts they give it.
// tools/images.js takes the arguments.

import path from 'node:path';
import { imageRows } from './images.js';
import { bad, checkDoc, isMap } from './tool-kit.js';

export const MAX_IMAGES_DOCS = 200;

const quoted = (s) => JSON.stringify(s.slice(0, 80));
// A name a folder could hold: a relative path such as guide/setup.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');

/** The list checked and sorted by name, as images <folder> sorts its files; InvalidParams for a bad entry, a name given twice or too many docs. */
export function named(docs, size) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_IMAGES_DOCS) throw bad(`docs must be an array of 1 to ${MAX_IMAGES_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name must be a relative file name such as guide/setup.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  return [...docs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * { images: [{ name, path, type, src, alt, width, height, problems }], shared: [{ src, names, alts }] } for a list
 * of { name, doc }: the rows portable-doc images <folder> --json prints for a folder holding those docs under
 * those names (name for file), each with its problems; shared each src (not '') used by more than one doc, in the order
 * it first appears, with those docs' names and every distinct alt they give it. Nothing is read or fetched.
 */
export function imagesSets(docs, size) {
  const images = [];
  const bySrc = new Map();
  // Each src's names and alts so far as sets beside its arrays, so a src used by many rows is checked
  // in one step a row, not a scan of every alt before it: a doc of one image many times stays linear.
  const had = new Map();
  for (const { name, doc } of named(docs, size)) {
    for (const row of imageRows(Array.isArray(doc) ? doc : doc.blocks)) {
      images.push({ name, ...row });
      if (row.src === '') continue; // no address: nothing to share
      let seen = bySrc.get(row.src);
      if (!seen) {
        seen = { src: row.src, names: [], alts: [] };
        bySrc.set(row.src, seen);
        had.set(row.src, { names: new Set(), alts: new Set() });
      }
      const sets = had.get(row.src);
      if (!sets.names.has(name)) {
        sets.names.add(name);
        seen.names.push(name);
      }
      if (!sets.alts.has(row.alt)) {
        sets.alts.add(row.alt);
        seen.alts.push(row.alt);
      }
    }
  }
  return { images, shared: [...bySrc.values()].filter((s) => s.names.length > 1) };
}
