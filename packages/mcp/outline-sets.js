// SPDX-License-Identifier: Apache-2.0
// The outline tool on a list of { name, doc }: each doc's title and headings, or one Markdown contents list
// for the set, by the code portable-doc outline <folder> runs (../cli/outline-folder.js). tools/outline.js
// takes the arguments.

import path from 'node:path';
import { outline, pick } from '../cli/commands/outline.js';
import { folderToc, titleOf } from '../cli/outline-folder.js';
import { bad, checkDoc, isMap } from './tool-kit.js';

export const MAX_OUTLINE_DOCS = 200;

const quoted = (s) => JSON.stringify(s.slice(0, 80));
// A name a folder could hold: a relative path such as guide/setup.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');

/** The list checked and sorted by name, as a folder walk sorts its files; InvalidParams for a bad entry, a name given twice or too many docs. lint-sets.js takes it too. */
export function namedDocs(docs, size) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_OUTLINE_DOCS) throw bad(`docs must be an array of 1 to ${MAX_OUTLINE_DOCS} { name, doc } entries`);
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
 * { docs: [{ name, title, headings }] } for a list of { name, doc }, sorted by name, each doc's headings as outline
 * gives them (with anchor when `anchors`); with `markdown`, { markdown }, what portable-doc outline <folder> --markdown
 * prints for a folder holding those docs under those names.
 */
export function outlineSets(docs, size, { anchors = false, markdown = false } = {}) {
  const sorted = namedDocs(docs, size);
  if (markdown) return { markdown: folderToc(sorted.map(({ name, doc }) => ({ file: name, doc })), '.html') };
  return {
    docs: sorted.map(({ name, doc }) => ({ name, title: titleOf(doc, name), headings: pick(outline(Array.isArray(doc) ? doc : doc.blocks), { anchors }).headings })),
  };
}
